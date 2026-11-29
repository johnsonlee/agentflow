# Chat read-aloud app slice

This addition reads the visible session-only recent-chat snapshot after an explicit
**Read aloud** button action. It is an app reader feature, not Microsoft's Immersive
Reader, translation, native narration calibration or a complete accessibility claim.

Open chat, choose a currently available local voice and optionally change reading
speed, then Read aloud. Pause/Resume and Stop apply to the current owned session.
The app choices are 0.75×, 1×, 1.25× and 1.5×; actual speed depends on the engine.
Voice/rate controls are disabled during reading; stop before selecting new values.
Each start uses the current last eight messages, with an 8192 UTF-16-unit total
bound including separating newlines. Oversized text is refused visibly rather than
truncated. New messages do not enter an active snapshot. No draft, hidden game data
or command execution is sent to speech. The original visual reader stays usable.

There is no automatic speech on chat open, message arrival, reload, voice discovery
or visibility return. Back to chat, Escape returning from reader controls, closing
chat, pagehide, hidden document and disposal stop the app session. Existing input
submit, caret restoration, native Tab/select/pointer defaults and scroll remain.
Preferences use only `craft.ui.chat-read-aloud.v1`: version, rate, optional bounded
voice-identity hint. They are independent of world saves. Corrupt or denied storage
uses defaults or keeps the current session value with a visible write-failure notice.
Cold restoration never starts speech and does not substitute a different voice.

The public browser adapter shares one page-scoped port for each actual
`window.speechSynthesis`. The controller lease refuses another app controller even
before native pending/speaking flags change. Unknown pending/speaking/paused speech
is refused without cancel/resume. The API exposes a global queue, not per-client
ownership. External scripts/extensions can still race that queue; universal speech
isolation is not claimed. Cancel invalidates the owned generation first. Only the
app's own paused, now-empty queue is normalized, because cancel does not reset pause.

Only voices reporting `localService === true` are selectable. Duplicate identities
are refused and disappearance is handled without remote/default fallback. This flag
is the browser's report, not measured proof of offline operation or network privacy.
No service, account, key, dependency or voice download is introduced. Some machines
have no usable local voice, unsupported APIs or audio/context failures; these states
are reported and never automatically retried. Speech strings are the same retained
message text, with no added SSML parser, filtering or generated markup. Engines may
interpret XML/SSML-like text differently; verbatim pronunciation is unverified.

Primary API references observed 2026-11-29:

- [Web Speech draft](https://webaudio.github.io/web-speech-api/) (27 October 2026
  Community Group draft, not a W3C Recommendation): global queue, pause/cancel,
  voice discovery and synthesis errors.
- [Local service flag](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesisVoice/localService).
- [Rate](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesisUtterance/rate):
  engines/voices may further constrain rates.
- [Voice discovery](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis/getVoices)
  and [voiceschanged](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis/voiceschanged_event).

## Verification still required

Model/DOM/adapter fixtures exercise a port boundary and do not synthesize audio.
Execution status belongs to dated, source-bound proof files; this document is a
verification protocol, not a snapshot of which revision has run. Different source/model
review precedes Root's scheduled checks. Existing chat transcript/text-size/recovery/
Game/Hud assertions must be preserved and checked with the affected source revision.
Fresh final-source browser evidence must cover desktop, portrait and landscape,
keyboard/touch focus/scroll, no-command leakage, cold preferences, cleanup and actual
available/unavailable/error paths. Capture real browser/OS/voice identity and actual
speech events separately from audible delivery. Events, mocks, screenshots and a
page video do not by themselves prove audible system speech, pronunciation, pause
quality or compatibility with assistive technology. Do not infer screen-reader
presence or suppress the existing live region. No extra physical-phone/CUA or
performance acceptance condition is introduced. Native Education version, graphics,
rights, full-scope parity and independent post-PR checks remain outstanding.

## Bounded asynchronous controls

Pause and Resume send one command per explicit action. A positive same-stack flag
can acknowledge synchronous ports; a false flag means **Pausing** or **Resuming**,
not immediate failure. The model observes public queue flags with optional utterance
pause/resume event wakeups, bounded by 1500 ms, 32 reads and a 50 ms scheduling
interval. These are application policies, not native processing deadlines. Duplicate
Pause/Resume is disabled while pending; Stop stays usable for the active request.

Stop invalidates the active request and transfers only its exact lease to cleanup.
Cancel does not clear native pause. Cleanup observes for at most 2000 ms/42 reads,
and may resume once only when this app's own pause was observed and the native
queue is empty/non-speaking. An already outstanding Resume is not repeated. A
never-observed Pause cannot be declared complete from an empty/unpaused snapshot.
Cleanup is distinct from active reading; repeated Stop is a true no-op. Other open
Chat/Book views receive coordinator status changes, but never start automatically.

At an unresolved endpoint, all observation timers and utterance listeners detach.
Only a minimal coordinator record remains, with no text, DOM or model callback.
The status says: “Speech controls did not settle. Reload the page before trying read
aloud again.” There is no recovery button, automatic retry or further native command.
This instruction does not prove that OS or unrelated speech was cleared by reload.
Safe acknowledged Stop/start remains available normally. Cleanup errors stay visible;
a confirmed quiet state with no outstanding own command can release its exact lease
even if cancel or listener disposal threw. No old attempt may affect a new lease.

Model/DOM fixtures use a scheduler seam or test timers only; they do not replace
native or Game clocks and do not prove audible output, native event timing or
universal isolation from external users of the global speech queue. Execution status
continues to belong to dated, revision-bound evidence, never this protocol text.
