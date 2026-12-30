const { randomUUID } = require("node:crypto");
const Application = require("../models/Application");
const User = require("../models/User");
const { MAX_EMAIL_ATTEMPTS, LEASE_MS, IST } = require("./workflowRules");

function emailConfigured() {
    return Boolean(process.env.RESEND_API_KEY && process.env.NOTIFICATION_FROM_EMAIL);
}
function publicNotification(event, appId) {
    return { id: String(event._id), applicationId: String(appId), type: event.type, title: event.title,
        message: event.message, jobTitle: event.jobTitle, company: event.company, status: event.status,
        interview: event.interview || null, createdAt: event.createdAt, readAt: event.readAt || null };
}
function emailText(event) {
    const lines = [event.message];
    if (event.interview) {
        const i = event.interview;
        const dt = new Intl.DateTimeFormat("en-IN", { timeZone: IST, dateStyle: "full", timeStyle: "short" }).format(new Date(i.startAt));
        lines.push("", `${i.round}: ${dt} IST (${i.durationMinutes} min)`, `${i.mode}: ${i.location}`);
        if (i.instructions) lines.push(i.instructions);
    }
    lines.push("", "Sign in to TalentNova to review the latest application and interview details.");
    if (process.env.PUBLIC_FRONTEND_URL) lines.push(process.env.PUBLIC_FRONTEND_URL);
    return lines.join("\n");
}

async function sendResend({ to, event }) {
    const response = await fetch("https://api.resend.com/emails", {
        method: "POST", signal: AbortSignal.timeout(25_000),
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json",
            "Idempotency-Key": `talentnova-notification/${event._id}` },
        body: JSON.stringify({ from: process.env.NOTIFICATION_FROM_EMAIL, to: [to], subject: `TalentNova: ${event.title}`, text: emailText(event) })
    });
    if (!response.ok) throw new Error("Notification email provider rejected the request.");
}
const eligible = now => ({ $or: [
    { emailState: "queued", $or: [{ emailNextAt: null }, { emailNextAt: { $lte: now } }] },
    { emailState: "sending", emailLeaseUntil: { $lte: now } }
], emailAttempts: { $lt: MAX_EMAIL_ATTEMPTS } });

async function deliverOne() {
    if (!emailConfigured()) return false;
    const now = new Date();
    // Expired final attempts must not remain stuck in a sending state.
    await Application.updateMany({ notifications: { $elemMatch: { emailState: "sending", emailAttempts: { $gte: MAX_EMAIL_ATTEMPTS }, emailLeaseUntil: { $lte: now } } } },
        { $set: { "notifications.$[event].emailState": "failed" },
            $unset: { "notifications.$[event].emailLeaseId": "", "notifications.$[event].emailLeaseUntil": "" } },
        { arrayFilters: [{ "event.emailState": "sending", "event.emailAttempts": { $gte: MAX_EMAIL_ATTEMPTS }, "event.emailLeaseUntil": { $lte: now } }], timestamps: false });
    const app = await Application.findOne({ notifications: { $elemMatch: eligible(now) } }).select("+notifications").sort({ createdAt: 1 });
    if (!app) return false;
    const event = app.notifications.find(n => n.emailAttempts < MAX_EMAIL_ATTEMPTS &&
        ((n.emailState === "queued" && (!n.emailNextAt || n.emailNextAt <= now)) ||
        (n.emailState === "sending" && n.emailLeaseUntil <= now)));
    if (!event) return false;
    const leaseId = randomUUID();
    const result = await Application.updateOne({ _id: app._id, notifications: { $elemMatch: { _id: event._id, ...eligible(now) } } },
        { $set: { "notifications.$.emailState": "sending", "notifications.$.emailLeaseId": leaseId,
            "notifications.$.emailLeaseUntil": new Date(now.getTime() + LEASE_MS) },
            $inc: { "notifications.$.emailAttempts": 1 } }, { timestamps: false });
    if (!result.modifiedCount) return false;
    const filter = { _id: app._id, notifications: { $elemMatch: { _id: event._id, emailLeaseId: leaseId } } };
    let sent = false;
    try {
        const recipient = await User.findOne({ _id: app.candidate, role: "candidate" }).select("email");
        if (!recipient?.email) throw new Error("Recipient not found.");
        await sendResend({ to: recipient.email, event });
        sent = true;
    } catch { console.warn("TalentNova notification email attempt failed."); }
    await Application.updateOne(filter, {
        $set: { "notifications.$.emailState": sent ? "sent" : (event.emailAttempts + 1 >= MAX_EMAIL_ATTEMPTS ? "failed" : "queued"),
            "notifications.$.emailNextAt": sent ? null : new Date(Date.now() + 120_000 * Math.pow(2, event.emailAttempts)) },
        $unset: { "notifications.$.emailLeaseId": "", "notifications.$.emailLeaseUntil": "" }
    }, { timestamps: false });
    return true;
}
module.exports = { emailConfigured, publicNotification, emailText, deliverOne };
