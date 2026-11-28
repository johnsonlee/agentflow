# Static block model export

The game menu offers **Export 3D model** while the current world is paused. Choose an
integer minimum corner and X/Y/Z sizes from 1 to 16 (at most 4096 cells). The bounds
preview names the exact included coordinate intervals. Prepare creates a detached
model; **Download GLB** is a separate explicit action. Back or Escape returns to the
game menu without resuming, submitting a chat command, or starting a download.

This is an application GLB visual-model feature, not Minecraft `.mcstructure`
interoperability, Structure Block acquisition/save/load, or native Education parity.
The file contains static block geometry and original procedural app textures. It
excludes actors, inventories, chest contents, private owners and editable-world data.
Blocks drawn by another view, such as Chalkboards, are explicitly refused. Empty,
unknown, unavailable, out-of-world or oversized regions are refused rather than
silently dropped or generated. The whole region and its one-cell neighbor halo must
already be loaded. Selecting near a chunk edge may require moving closer first.

A snapshot copies and freezes plain cell/light arrays and bounds. The live World and
Chunk references stay only in a source-validity closure; the codec receives none.
World revision, cell revision/chunk identity (including ABA and unload/reload), packed
light, source leases and active Game/lifecycle/realm/time are rechecked. It does not
save, acquire a source lease, move owners, generate chunks, or mutate the live scene.
The existing Pause action may save before this screen opens; that existing save is
separate from the read-only export action. A stale model must be prepared again.

One shared emitter serves old chunk rendering and the finite crop. Crop occlusion
uses air outside the selected region so cut faces are present, including the bottom
at world Y0 (the old gameplay renderer still omits its world-floor bottom). Distinct halo shape
and ambient-occlusion context preserves boundary fence connections, liquid surface
height and other existing
geometry rules. This avoids replacing non-cube blocks with an approximate cube model.
The retained pre-refactor mesher is a test-only historical ordering oracle; production
has one emitter. Existing block/item IDs, recipes, save schemas, atlas ordering and
pixels are unchanged.

Only **Original textures** are supported. If another pack is selected, export explains
how to choose **Use original textures** in the title's Resource Packs menu. It never
changes the pack automatically or infers permission to export borrowed native artwork.
The texture module compares the actual raster/layout with original generation before
making a detached immutable copy. This is not a distribution license for other assets.

The Three adapter creates only its own group, geometries, materials and texture. It
bakes the app shader's encoded shade/AO, sky and block-light formula at the captured
daylight into RGB. Held light, fog, sky, animation, actors and view effects are excluded.
Water and translucent blocks retain separate materials; sorting/appearance is an app
approximation. One voxel unit is one meter by app choice, not native calibration.
The binary GLB is capped at 16 MiB and checked for bounded GLB2/chunk framing before a
browser-local download. Cancel, a changed source/session, timeout or disposal invalidates
pending results and releases only screen-owned resources/URLs. Encoding never downloads
automatically. A requested browser download does not prove the file was saved by a user.

Source and mock-adapter tests do not prove an actual GLB codec, embedded PNG orientation,
materials or external interoperability. Future acceptance requires fresh source/CPU
checks, independent parsing and Khronos validation of the actual downloaded bytes,
reopening that disk file with a separately authored viewer, and final-SHA desktop plus
portrait/landscape touch/keyboard flows with actual controls and ownership snapshots.
Independent required post-PR checks remain mandatory. Native target version, graphics,
asset rights/distribution and full Education scope remain unverified. No performance
acceptance is claimed; these are correctness limits and tests.
