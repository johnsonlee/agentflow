# Read the visible book page

**Read page text** reads only the currently mounted writable or signed page body.
Choose an available local voice and speed, then explicitly start. Pause/Resume and
Stop use the same page-scoped browser speech port and exact-session lease as chat.
A busy other reader is refused; disposing a rejected reader does not stop its owner.

The snapshot is the current textarea value or signed page's text, limited by the
existing 256 UTF-16-unit application page domain. Other pages, title, author, photo
captions, image data, Portfolio and hidden owners are excluded. The visible book
and its normal editing tools remain unchanged. No HTML/SSML filter or generated
markup is added; literal pronunciation still depends on actual platform evidence.
This is not official Immersive Reader, translation or OCR.

Reading never commits a draft, signs, saves, selects photos or exports PDF. The
existing explicit Done/sign actions retain their original commit and refusal rules.
Reading stops before page/body/view transitions, signing, photo selection and PDF
preparation, and on hide/close, pagehide, hidden document or per-open view disposal.
Returning to a page, changing voices, restoring preferences or reopening a book never
starts speech. The per-open view is disposed through the existing BookScreen.hide
Game cleanup path. No new public BookScreen.dispose contract is introduced.

`craft.ui.book-read-aloud.v1` stores UI-only rate and voice preference, independently
of chat preferences and world saves. Denied writes keep the current in-session value
across page rerenders and reopen within the same BookScreen; cold construction reads
only stored preferences. Missing/ambiguous/nonlocal voices are unavailable without a
remote/default fallback. Browser `localService` reporting is not measured proof of
network privacy or offline synthesis.

The existing book session's read-only current() guard is checked around the mounted
snapshot and at control/model event boundaries. Reading does not acquire an inventory
mutation lease or use export permissions. Lifecycle and visible-page transitions stop
the owned session, but no instantaneous observation of arbitrary external mutation or
clock/polling hook is claimed. Editor caret/direction/scroll are captured on actual blur;
focus returns before a speech control is disabled without reconstructing the editor.

## Verification protocol

Execution status is maintained in dated source/receipt artifacts, not in this text.
Preserve all D2 lease/reentrancy checks and old BookScreen/PDF/photo/commit tests.
New context tests must distinguish chat defaults from one-page/256-unit bounds,
shared-port overlap, unavailable voice, stale owner, late callback/throw, source
replacement, pending photo/PDF, caret/scroll, signed immutability and preference denial.
The event/DOM fixtures are explicit models, not native layout, keyboard or audio proof.

Fresh final-source desktop 1280×800, portrait 390×844 and landscape 915×412 flows must
show public opening/editing/reading/navigation/closing and cold book preservation,
without helper pose/owner/action setters. Record real voice identity, browser errors,
speech events and queue flags separately from observed audible delivery. A mock/event,
screenshot or page video alone does not prove system speech or assistive-technology
compatibility. Preserve unavailable paths and all failures. No physical-phone/CUA or
performance acceptance condition is added.

[Education accessibility documentation](https://edusupport.minecraft.net/hc/en-us/articles/360061503031-Accessibility-Features)
lists Book&Quill and signed books as reader entry points. That baseline does not prove
this app policy, native client/version equivalence, voice quality or full Education parity.
Native graphics, effective-pack/distribution rights, full-scope and post-PR requirements
remain separate.
