# Simplified Interview Scheduling

## Goal

Make interview scheduling a natural part of the existing candidate conversation. Recruiters should not have to choose between email, calendar notifications, templates, or delivery methods.

## Core Approach

- Send every interview proposal through the two-way Reqcore inbox.
- Use the recruiter as the visible sender and route candidate replies back to the existing conversation.
- Attach an ICS calendar invitation so candidates can add the interview to Google Calendar, Outlook, Apple Calendar, or another calendar without a Reqcore calendar integration.
- Keep Reqcore as the source of truth for the interview and its confirmation state.
- Remove the separate no-reply invitation flow.

## Recruiter Experience

The scheduling form should ask only for:

- Date and time
- Duration
- Interview format or location
- Interviewers
- An optional personal note

Reqcore should automatically apply the organization defaults, detect the timezone, generate the message, attach the ICS invitation, and send it through the candidate conversation.

## Candidate Experience

The candidate receives one email containing the interview details, calendar invitation, and clear actions:

- Confirm
- Request another time
- Decline

They can also reply normally. Replies and interview responses remain visible in the same Reqcore conversation.

Reschedules and cancellations should be sent through the same thread with an updated ICS invitation, using the same event identifier so calendar applications update the existing event.

## Recruiter Outcome Actions

- Cancelling an interview is candidate-facing after a proposal has been sent. Reqcore sends a cancellation message and calendar cancellation through the existing conversation.
- Marking an interview completed or no-show is an internal recruiting outcome. It does not contact the candidate.
- Recruiter controls must state whether the candidate will be contacted before the action is confirmed.
- A status change and its candidate-message delivery are separate outcomes. If delivery fails, the status remains accurate while the failed message stays visible and retryable.
- Deleting an interview is administrative and never contacts the candidate. A scheduled interview with a sent proposal must be cancelled before it can be deleted.

## Self-Service Booking

Instead of proposing one time, a recruiter can offer availability and let the candidate book.

- The scheduling form has two modes: **Pick a time** (the proposal flow above) and **Let the candidate choose**.
- In self-service mode the recruiter describes availability as rules — a date range, weekdays, one or more daily time windows, slot spacing and minimum notice — in their own timezone. The rules are expanded into concrete start times (`shared/interview-booking.ts`), previewed live, and individual times can be removed by clicking them.
- Times the hiring team is already interviewing (any `scheduled` interview created by the recruiter or listing one of the interviewers) are always removed. On plans with calendar sync, the recruiter can also skip times their connected calendar (Google Calendar or Microsoft 365) marks busy; interviewers who are members with a connected calendar are checked too.
- The offer is stored as an `interview_booking_request` and the booking link goes out through the candidate conversation, so it is visible in the inbox and counts against the same Free conversation allowance as a proposal.
- The candidate opens a signed link (`/interview/book?token=…`), sees the remaining times in their own timezone, and books one. The interview is created at that moment with the candidate's response already `accepted` and `booked_by_candidate_at` set; the candidate is moved into the interview stage exactly as when a recruiter schedules; the recruiter's connected calendar (Google Calendar or Microsoft 365) gets the event; a confirmation with an ICS invitation is sent through the same conversation as the recruiter; and the recruiter is notified. The candidate's pick itself is recorded as an inbound message.
- Slots are re-checked when the page loads and again under a lock when a slot is booked, so two candidates cannot take the same interviewer's time. A slot that was just taken is refused with the remaining times.
- The candidate can also say **None of these times work** with an optional note. The request is marked declined, the note lands in the conversation, and the recruiter is notified.
- Links expire after 3, 7 or 14 days. An open request whose link has lapsed, or that has no future time left, reads as expired without a background job.
- Withdrawing a booking link is a recruiter action: the link stops working immediately and the candidate is emailed only if the recruiter chooses to. The confirmation dialog says which.
- Rescheduling a booked interview uses the ordinary reschedule flow; the booked interview is a normal interview in every other respect.

## Calendar Integrations

Calendar integration (Google Calendar or Microsoft 365 / Outlook) should be optional. The ICS invitation covers the candidate-facing calendar experience without OAuth or calendar webhooks. Each user connects one provider; `server/utils/calendar.ts` dispatches to the provider module for that user, and every interview records which provider its event lives in.

A connected calendar synchronizes recruiter availability (busy times hidden from self-service booking) and internal events (the booked interview appears in the recruiter's calendar), but candidate communication and confirmation continue to flow through Reqcore.

## Reliability

Interview state, message delivery, and calendar delivery should be tracked separately. Reqcore should never report that a proposal was sent when only the interview record was created.

Failed messages should remain visible and retryable. Calendar attachment or synchronization failures should not lose the interview or conversation.

## Free Plan

The free plan can limit the number of tracked candidate conversations or interview processes. When the limit is reached:

- Make upgrading the primary action.
- Explain that upgrading preserves replies, confirmations, calendar updates, and shared history.
- Allow the recruiter to continue outside Reqcore through a less convenient manual fallback.
- Never hide existing replies or block critical updates to an interview already in progress.

The upgrade should sell a coordinated and reliable workflow rather than create a dead end during active hiring.
