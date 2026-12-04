# BTI Platform - User Troubleshooting Guide

Plain-language fixes for the problems end users most often hit. If you're a developer or operator looking for server-side/Docker troubleshooting, see `docs/08_Deployment_Operations/TROUBLESHOOTING.md` instead - this guide is written for someone using the browser dashboard, not the infrastructure behind it.

---

### "I didn't receive my invite email."

Outbound email may not be configured in your organization's environment yet - in that case invite emails silently don't go out, with no error shown to the Admin who sent them either. Contact your IT Head or Admin and ask them to confirm the invite was sent, or to give you the setup link directly.

### "My TOTP code isn't working."

- Make sure your phone or device's clock is accurate - TOTP codes are time-based and only valid for a short rolling window (about 30 seconds). A clock that has drifted even a minute or two will produce codes that don't match.
- Make sure you're reading the current code, not one that just expired - wait for the app to generate a fresh one and try again promptly.
- If you've lost access to your authenticator app entirely, you cannot reset TOTP yourself from the login screen. Contact your IT Head or Admin to have your account reset.

### "I'm locked out after too many failed login attempts."

After five failed attempts, your account is locked for 15 minutes as a security measure. Wait out the lockout window and try again with the correct password, or contact an Admin if you need it cleared sooner.

### "The Storage vault keeps locking on me after a few minutes."

This is expected behavior, not a bug. The vault uses its own short session, separate from your main login, and automatically locks again after 10 minutes without activity. Simply re-enter a fresh TOTP code to resume. If you've entered the wrong code three times in a row, the vault locks for 15 minutes regardless of activity - wait it out before trying again.

### "I can't access a page I used to see."

This usually means one of two things:

1. **Your role changed.** An Admin may have adjusted your account's role or permissions.
2. **Your account status changed.** If your account moved into pending_approval, suspended, or under_review, you'll be redirected away from normal pages until that's resolved (see the FAQ for what each status means and how to get back to active).

Either way, contact your IT Head or Admin - they can see your current role and account status and explain what changed.

### "My incident PDF export fails."

This is a known issue currently affecting PDF export from the Incident Detail page - attempting the export can return a server error instead of a file. There's no user-side workaround at the moment. Note the incident ID and report it to your IT/development team; they are aware of this bug and have it logged for a fix.

### "I see a risk score or alert that looks wrong, or says 'synthetic' somewhere."

Occasionally, if the platform hasn't yet computed a complete risk score for a user (for example, not enough historical data yet), it may generate a placeholder value rather than show nothing. If you ever see a label like "synthetic" attached to a score, do not treat it as a real assessment - flag it to your IT/development team so they can confirm whether that user's real score is still pending.

### "The platform logged me out unexpectedly."

A small number of situations will force a logout outside of normal session expiry: your account being suspended, a security-related alert affecting your account, or your account being flagged for extended inactivity by the monitoring agent. If this happens and you don't believe you did anything that should have triggered it, contact your IT Head.

---

If none of the above matches your issue, contact your Admin or IT Head directly - include the page you were on, roughly what time it happened, and any error message shown.

*Last updated: 2026-12-03*
