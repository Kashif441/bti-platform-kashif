# BTI Platform - Admin & IT Head Guide

This guide covers the management workflows available to Admin and IT Head accounts, in User Management, Settings, Assets, and Reports. For general platform navigation shared with other roles, see the User Manual.

---

## 1. Inviting a New User

1. Go to **User Management**.
2. Click **Send Invite** and fill in the person's name, email, and role.
3. The platform emails them a one-time setup link. No password is set by you - the user chooses their own.
4. The invited user's account sits in **pending_invite** status until they open the link.

If the email never arrives, check with whoever manages the mail server - outbound email (SMTP) may not be configured in this environment. You can regenerate and resend the invite from the same page with **Resend Invite**.

## 2. Approving New Accounts

Once a user opens their invite link and sets a password, their account moves to **pending_approval** and appears in the **Pending Approvals** panel on the User Management page.

- Click **Approve** to activate the account - the user gets a confirmation email and can now log in.
- Click **Reject** to send them back to pending_invite (they'll need a fresh invite link).

No account can be used to log in until an Admin has explicitly approved it, even after the user has set their own password.

## 3. The Pending-Suspension Panel

When a user has an open HIGH or CRITICAL severity incident that hasn't been resolved, the platform starts a countdown toward automatically suspending their account. This panel shows:

- Every user currently on that countdown.
- How long ago the triggering incident was opened.
- Minutes remaining before auto-suspension - the display turns red once it drops under 2 minutes.

You can click **Suspend Now** at any point to suspend the account immediately rather than waiting out the countdown. This panel only appears when there's at least one user actively on the clock.

## 4. The Pending-Reactivation Panel

A suspended user can attempt to clear their own suspension by correctly answering their security questions (see the User Manual and FAQ). Doing so does **not** reactivate them automatically - it moves them into an **under_review** state and notifies you.

This panel lists every user currently under_review. Click **Reactivate** once you've independently verified the suspension is safe to lift. The user receives a confirmation email and can log in again immediately.

## 5. Managing the Asset Registry (Crown Jewels)

Go to **Assets** to view, add, edit, or remove entries in the sensitivity registry. Each asset is assigned a tier reflecting how sensitive it is; higher tiers push a user's risk score up more when that user interacts with the asset.

- Use **Add Asset** to register a new system, file share, or resource.
- Assign the correct sensitivity tier when creating or editing an entry - this directly affects how risk scores are calculated for anyone who touches that asset.
- An asset that doesn't match anything in the registry is treated at a default middle tier rather than the lowest - keep the registry populated for anything genuinely low-sensitivity so it isn't over-weighted by default.

## 6. Tuning Risk Weights (Settings)

The Settings page lets you adjust how heavily each of the four signals - ML anomaly score, behavioral baseline deviation, contextual indicators, and asset sensitivity - contributes to a user's overall risk score. The platform validates that your adjusted weights sum to 1.0 before accepting them.

**Known limitation - read before changing weights:** tuned weights are held in memory on the backend and are **not** saved to the database. If the backend service restarts for any reason (deployment, crash, server reboot), your custom weights are silently reset to the platform defaults. There is currently no warning banner for this in the UI. If you tune the weights, note down the values you chose, and re-check them after any planned maintenance or outage.

## 7. Generating Reports

The **Reports** page offers four report types, each with a configurable time window (7/14/30/60/90 days):

| Report | Format | Contents |
|--------|--------|----------|
| Incidents | PDF | All incident cases opened in the selected window |
| Alerts | PDF | All alerts dispatched in the selected window |
| Risk Summary | PDF | Open HIGH/CRITICAL alerts grouped by user |
| Audit Trail | CSV | Full audit log for the selected window, for compliance/forensic use |

Select a window, click the report card's download button, and the file downloads directly to your browser. These pages require Manager-level access or above - if a lower-privileged account tries to call the underlying endpoints directly, the server returns a 403 regardless of what the UI shows.

## 8. A Note on Roles Below Admin/IT Head

The platform's role hierarchy includes intermediate tiers (Team Lead, Manager) with partial access to some of the pages above - for example, a Manager may see Assets, Connectors, and Audit without full User Management access. If your organization uses these tiers, assign them from the same User Management invite flow by choosing the appropriate role when sending the invite.

---

*Last updated: 2026-12-03*
