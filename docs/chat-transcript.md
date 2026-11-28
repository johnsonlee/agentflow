# Recent chat reader

Opening Chat shows the last eight messages from the current Game in a labeled, scrolling
reader. The closed-gameplay HUD still fades each transient line after six seconds and
removes it after seven. The reader is separate from those timers; it does not retain an
unbounded history or write messages to preferences, world saves, exports or commands.
A new Game starts with an empty model. Chat text-size preferences continue to apply.

“Read recent chat” focuses the reader without submitting the draft. Arrow/Page keys,
Tab and touch scrolling keep their native defaults. “Back to chat” restores the draft
selection; Escape closes text settings first, returns from the reader/controls to the
entry next, and closes Chat from the entry. Only a submit from the focused entry can
send a message. Reader/settings buttons have `type="button"`.

New messages follow the bottom only when already there. While reading earlier messages,
retained DOM lines preserve the first visible message and its relative position. If
that message is evicted by the eight-message bound, the reader moves to the oldest
remaining line and reports the eviction. “Latest” explicitly moves to the end. Opening
Chat starts at the latest messages. Historical hydration happens with live announcements
off; new visible additions use a polite log. Actual assistive-technology announcements
remain unverified.

The Hud-owned source has immutable snapshots and independently removable observers.
Observer exceptions cannot prevent other observers or the original HUD message path.
A reentrant append updates bounded state without recursively notifying: remaining
observers receive the newest snapshot in that finite pass; an earlier observer can
read that current state or receive it on the next normal notification. Observers added
during a pass wait until the next pass, removed observers do not run, and disposing
the source cancels its observers and clears its session data. Chat disposal unsubscribes
without resuming gameplay input; ordinary close keeps the existing resume callback.

The eight-message cap, responsive dimensions and focus sequence are application choices,
not exact Minecraft Education calibration, narration/TTS support or full accessibility
parity. This source draft has no executed compiler, unit or browser checks. Different
source/model review, actual final-SHA desktop and touch portrait/landscape keyboard,
selection, native-pan, visible-control, cold-preference and ownership checks are required.
Browser tests must record real scroll outcomes and ordinary controls, rather than set
scrollTop or call scrollIntoView to manufacture reachability. Independent required
post-PR checks and all original ticket gaps remain outstanding.

When Latest becomes disabled at the end of the reader, a focus on that button moves
to the reader before the disabled state is applied. This also covers layout/font and
message updates; it does not move focus from the entry, text settings or another
control. Escape can then return to the preserved draft selection through the existing
Chat handler. Hidden and disposed Chat instances do not repair focus. This focused
control repair still needs different source review and new actual final-source browser
evidence; previous reader checks do not prove this change.
