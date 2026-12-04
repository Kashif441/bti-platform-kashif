# BTI Platform - Frequently Asked Questions

## Why do I need to set up TOTP twice - once for login, once for the Storage vault?

These are two separate protections for two separate things. Your login TOTP protects your session as a whole. The Storage vault asks for a second, independent TOTP code because it guards access to files specifically - even someone who had already gotten past your login (for example, on a device you left unlocked) would still be stopped at the vault. The vault session is also shorter-lived: it locks itself again after 10 minutes of inactivity, regardless of how long your main login session has left.

## What happens if I don't acknowledge an alert?

Alerts left unacknowledged past a set time window are automatically escalated to a higher severity and re-sent through the alert channels (email/Slack). For a user already at HIGH or CRITICAL risk, leaving the underlying incident unresolved also starts the auto-suspension countdown described below. Acknowledging an alert as soon as you've reviewed it stops the escalation clock for that alert - it does not by itself close the incident.

## What happens if my account gets suspended?

You'll be logged out and shown a security challenge screen instead of the normal login. Answer your three security questions (set up at first login) correctly, and your account moves into an **under_review** state - not back to active. An IT Head or Admin must still manually reactivate your account from their side before you can log in again. This two-step design means a correct security-question answer alone is never enough to get back in; a human always reviews the reactivation.

## Can I get my account un-suspended myself?

Partially. You can clear the automated security challenge yourself by answering your security questions correctly, which moves your account to "under review" and notifies your IT Head. But final reactivation is always done by an IT Head or Admin - there's no fully self-service path back to an active account once suspended.

## Why does the Heatmap show "General" for some employees?

The departmental Heatmap groups risk scores by department. If an employee isn't matched to a specific department in the platform's records, they currently fall back into a generic "General" bucket rather than being excluded. This is a known simplification, not a sign that something is broken - it usually means that employee's department assignment hasn't been set or synced yet. Contact your IT Head if you believe someone is missing a department.

## Is my file-access and email activity being monitored?

Yes. That is the platform's core function: it builds a behavioral baseline for each user from signals like login times, file operations, email activity, and device/USB events, and flags significant deviations from that baseline as potential insider-threat risk. This is run organization-wide as part of the platform's security program, not targeted selectively - if your organization has deployed the monitoring agent to your device, your activity contributes to your risk score the same way everyone else's does.

## Why did my risk score change after an Admin edited the Settings page?

An Admin or IT Head may be adjusting the relative weight given to different risk signals (ML anomaly detection, behavioral baseline deviation, contextual indicators, asset sensitivity). This is an organization-wide setting, not something tied to you individually, and can shift scores across many users at once. If you have concerns about a specific score, ask an Analyst to show you its SHAP explanation chart - it shows exactly which behaviors contributed.

## Why can't I see a page I used to be able to see?

Either your role changed, or your account moved into a restricted status (pending_approval, suspended, or under_review). See the Troubleshooting Guide for what to do next.

---

*Last updated: 2026-12-03*
