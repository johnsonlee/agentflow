import { TextureImportSession } from '../ui/textureImportSession';
import { TextureImportQueue } from '../ui/textureImportQueue';
import {showModelExport} from '../ui/modelExport';
import {snapshotOriginalAtlas} from '@craft/textures';
import {defaultModelBuilder,downloadBlob} from '../rendering/export/model-export-session';
import { hasWorldBookPhotos, validateWorldBookImages } from "../persistence/bookImages";
import {recoverCameraCapture,CAMERA_JOURNAL_KEY}from "../persistence/cameraCaptureJournal";
import { tryBlockById, blockId, allAtlasTextureNames, parseSave, seedFromString, stackId, WORLD_HEIGHT, type PortalContactTicket, type GameMode, type SaveData } from "@craft/engine";
import { buildAtlas, encodeRgbaPng, MAX_TEXTURE_PNG_BYTES, preparePngTexturePack, textureInflateDiagnostics, type TexturePngProvenance, MAX_PACK_BYTES, parseLocalTexturePack, type ParsedLocalTexturePack, type TextureAtlas } from "@craft/textures";
import { readLocalTexturePack, writeLocalTexturePack } from "../persistence/resourcePackStore";
import { blockIcon } from "../ui/icons";
import { Game, SAVE_KEY } from "./game";
import { createWorldImportScreen, downloadWorldBackup } from "../ui/worldSaveImport";
import { WORLD_IMPORT_BACKUP_KEY } from "../persistence/worldSaveImport";
import "../ui/style.css";

const app = document.getElementById("app")!;
const textureKeys = allAtlasTextureNames();
const originalAtlas = buildAtlas(textureKeys);
let atlas = originalAtlas;
interface LocalPack { pack: ParsedLocalTexturePack; bytes: Uint8Array<ArrayBuffer>; atlas: TextureAtlas }
let localPack: LocalPack | null = null;
let packNotice = "";
let resourceGeneration = 0;
let resourceBusy = false;
const textureImports = new TextureImportQueue();

async function prepareLocalPack(bytes: Uint8Array<ArrayBuffer>): Promise<LocalPack> {
  const pack = await parseLocalTexturePack(bytes, textureKeys);
  return { pack, bytes: bytes.slice(), atlas: buildAtlas(textureKeys, pack.tiles) };
}
const params = new URLSearchParams(location.search);
const touch = params.has("touch")
  ? params.get("touch") !== "0"
  : window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
document.body.classList.toggle("touch", touch);

let game: Game | null = null;
let importNotice = "";
let disposeImport: (() => void) | null = null;
function leaveImport(): void { disposeImport?.(); disposeImport = null; }

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
}

function button(text: string, onClick: () => void, className = "mc-button"): HTMLButtonElement {
  const b = el("button", className, text);
  b.addEventListener("click", onClick);
  return b;
}

function loadSave(): SaveData | null {
  try {
    const text = localStorage.getItem(SAVE_KEY);
    return text ? parseSave(text) : null;
  } catch {
    return null;
  }
}

function screen(className: string, ...children: HTMLElement[]): HTMLElement {
  const s = el("div", `screen ${className}`);
  const panel = el("div", "panel menu-panel");
  panel.append(...children);
  s.appendChild(panel);
  return s;
}

function showTitle(): void {
  try{recoverCameraCapture();}catch(error){
    app.replaceChildren();const panel=el("div","panel");panel.append(el("h2","","Camera save recovery"),el("p","", "A committed Camera photo needs storage recovery. Free browser storage space without clearing this site's data, then retry. Existing world and journal are preserved."),button("Retry Camera recovery",showTitle),button("Download Camera recovery data",()=>{const raw=JSON.stringify({cameraJournal:localStorage.getItem(CAMERA_JOURNAL_KEY),world:localStorage.getItem(SAVE_KEY),photos:localStorage.getItem("craft.portfolio.v1")});downloadWorldBackup(raw);}));app.append(panel);return;
  }

  leaveImport();
  resourceGeneration++;
  app.replaceChildren();
  const title = el("div", "title-screen");
  const logo = el("div", "logo");
  for (const name of ["grass", "oak_log", "bricks", "glass", "diamond_ore"]) {
    const img = el("img");
    img.src = blockIcon(atlas, blockId(name));
    img.alt = "";
    logo.appendChild(img);
  }
  const heading = el("h1", "", "AgentFlow Craft");
  const tagline = el("p", "tagline", "Build, explore and learn — in your browser");
  const menu = el("div", "menu-buttons");
  const save = loadSave();
  if (save) menu.appendChild(button(`Continue “${save.name}”`, () => startGame({ save }), "mc-button primary"));
  menu.appendChild(button("Create New World", showCreate, save ? "mc-button" : "mc-button primary"));
  menu.appendChild(button("Import world / backup", showWorldImport));
  let previous: string | null = null;
  try { previous = localStorage.getItem(WORLD_IMPORT_BACKUP_KEY); } catch { /* The world menu remains usable if backup storage is unavailable. */ }
  if (previous !== null) { const raw = previous; menu.appendChild(button("Download previous world backup", () => { try { downloadWorldBackup(raw); } catch { importNotice = "The backup download could not start. Your saved world is unchanged."; showTitle(); } })); }
  menu.appendChild(button("Resource Packs", () => showResourcePacks()));
  menu.appendChild(button("How to Play", showHelp));
  title.append(logo, heading, tagline, menu);
  if (importNotice) { const status = el("p", "save-status", importNotice); status.setAttribute("role", "status"); title.append(status); }
  if (packNotice) { const status = el("p", "pack-status", packNotice); status.setAttribute("role", "alert"); title.append(status); }
  title.append(el("p", "footer", localPack
    ? "Not affiliated with Mojang or Microsoft. Local texture packs stay on this device."
    : "Not affiliated with Mojang or Microsoft. Original procedural artwork."));
  app.appendChild(title);
}

function showWorldImport(): void {
  if (game || resourceBusy) return;
  leaveImport();
  const generation = ++resourceGeneration;
  const screen = createWorldImportScreen({
    storage: { getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value) }, saveKey: SAVE_KEY,
    stillCurrent: () => game === null && !resourceBusy && resourceGeneration === generation,
    onBack: showTitle,
    onImported: () => { importNotice = "World imported. Choose Continue to open it."; showTitle(); },
  });
  disposeImport = screen.dispose;
  app.replaceChildren(screen.element);
}

/** Local texture changes are staged and committed only while no Game is active. */
function showResourcePacks(message = ""): void {
  leaveImport();
  if (game || resourceBusy) return;
  const generation = ++resourceGeneration;
  interface PngChoice { key: string; name: string; pngSha256: string; rgbaSha256: string; provenance: TexturePngProvenance }
  interface PreparedChoice { local: LocalPack; png: PngChoice | null }
  const status = el("p", "pack-status", message); status.setAttribute("role", "status");
  const current = el("p", "pack-current", `Current: ${localPack?.pack.name ?? "Original textures"}`);
  const coverage = el("p", "pack-coverage");
  const previewLabel = el("h3", "", "Preview");
  const previews = el("div", "pack-previews");
  const details = el("details", "pack-details");
  const input = el("input"); input.type = "file"; input.accept = ".json,application/json"; input.hidden = true; input.setAttribute("aria-label", "Texture pack file");
  const use = button("Use pack", () => { const choice = session.candidate?.value; if (choice) void commit(choice); }, "mc-button primary"); use.hidden = true;
  const pngControls = el("fieldset", "pack-png-controls");
  pngControls.append(el("legend", "", "Import one PNG texture"));
  const keyLabel = el("label", "", "Texture key"), keySelect = el("select"); keySelect.setAttribute("aria-label", "PNG texture key");
  for (const key of textureKeys) { const option = el("option", "", key); option.value = key; keySelect.append(option); }
  const nameLabel = el("label", "", "Pack name"), pngName = el("input"); pngName.type = "text"; pngName.value = "Local PNG texture"; pngName.setAttribute("aria-label", "PNG pack name");
  keyLabel.append(keySelect); nameLabel.append(pngName);
  const pngInput = el("input"); pngInput.type = "file"; pngInput.accept = ".png,image/png"; pngInput.hidden = true; pngInput.setAttribute("aria-label", "PNG texture file");
  const selectPng = button("Choose PNG texture", () => { invalidate(); pngInput.click(); });
  pngControls.append(keyLabel, nameLabel, selectPng, pngInput, el("p", "hint", "Select the exact texture key. Filenames are not mapped automatically. PNG: square 16 or 32 pixel RGBA8; compressed image data up to 8192 bytes."));
  const selectedPreview = el("div", "pack-selected-preview"); selectedPreview.hidden = true;
  const select = button("Import texture pack", () => { invalidate(); input.click(); });
  const reset = button("Use original textures", () => { invalidate(); void commit(null); });
  const back = button("Back", showTitle);
  const hint = el("p", "hint", "Choose a compatible application texture pack (.json). Standard Minecraft packs are not supported here.");
  const s = screen("resource-packs-screen", el("h2", "", "Resource Packs"), current, coverage, previewLabel, previews, details, select, input, pngControls, selectedPreview, use, reset, back, hint, status);
  app.replaceChildren(s);
  const visible = () => s.isConnected && generation === resourceGeneration && game === null;
  const feedback = (text: string, error = false) => {
    status.textContent = text; status.setAttribute("role", error ? "alert" : "status");
    status.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  const renderPreview = (choice: LocalPack | null) => {
    const active = choice?.atlas ?? originalAtlas;
    const applied = choice?.atlas.report.appliedKeys.length ?? 0;
    coverage.textContent = `${applied} of ${textureKeys.length} textures replaced; ${textureKeys.length - applied} use original artwork.`;
    previews.replaceChildren();
    for (const name of ["stone", "glass", "oak_log", "diamond_ore", "iron_ingot", "element_constructor", "compound_creator", "material_reducer", "lab_table"]) {
      const image = el("img"); image.src = blockIcon(active, stackId(name), 48); image.alt = name.replaceAll("_", " "); previews.append(image);
    }
    details.replaceChildren(el("summary", "", "Pack details"));
    if (choice) {
      const report = choice.atlas.report;
      details.append(el("p", "", `Images supplied: ${choice.pack.tiles.size}. Textures replaced directly: ${report.directAppliedKeys.length}. Station faces using the shared image: ${report.inheritedAppliedKeys.length}. ${report.source16Count} effective tiles at 16×16; ${report.source32Count} at 32×32. ${report.expanded16To32Count} tiles expanded by 2×.`), el("p", "pack-hash", `SHA-256: ${choice.pack.contentSha256}`));
    } else details.append(el("p", "", "Original generated artwork."));
  };
  const busy = (value: boolean) => { resourceBusy = value; for (const control of s.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement>("button,input,select")) control.disabled = value; };
  const session = new TextureImportSession<PreparedChoice>(textureImports, visible, {
    clear: () => {
      use.hidden = true; selectedPreview.hidden = true; selectedPreview.replaceChildren();
      previewLabel.textContent = "Preview"; renderPreview(localPack);
    },
    candidate: choice => showCandidate(choice.value),
    failed: (error, phase) => {
      if (phase === 'persist') feedback("The texture choice could not be saved. Your current textures and world are unchanged. Try again.", true);
      else failed(error);
    },
    busy,
  });
  const invalidate = () => session.invalidate();
  disposeImport = invalidate;
  keySelect.addEventListener("change", () => { if (!resourceBusy) invalidate(); });
  pngName.addEventListener("input", () => { if (!resourceBusy) invalidate(); });
  const showCandidate = (choice: PreparedChoice) => {
    const { local: prepared, png } = choice;
    previewLabel.textContent = `Preview: ${prepared.pack.name}`; renderPreview(prepared); use.hidden = false;
    if (png) {
      const tile = prepared.atlas.sourceTile(png.key), image = el("img");
      // Display encoding only. Import pixels/hashes never come from Canvas or this image.
      const bytes = encodeRgbaPng(tile.width, tile.height, tile.rgba);
      image.src = `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`; image.alt = `Selected texture ${png.key}`;
      const provenance = el("details", "pack-details");
      provenance.append(el("summary", "", "PNG source details"), el("p", "pack-hash", `PNG SHA-256: ${png.pngSha256}\nRGBA SHA-256: ${png.rgbaSha256}\nConverted JSON SHA-256: ${prepared.pack.contentSha256}`), el("p", "pack-hash", `Raw color metadata (not converted): ${JSON.stringify(png.provenance.colorMetadata)}. Chunk provenance: ${JSON.stringify(png.provenance.chunks)}`));
      selectedPreview.replaceChildren(el("h3", "", `Selected texture: ${png.key}`), image, el("p", "", `${png.name} · ${tile.width}×${tile.height}`), provenance); selectedPreview.hidden = false;
    }
    feedback("Ready to use. Your current textures change only when you choose Use pack.");
  };
  async function commit(choice: PreparedChoice | null): Promise<void> {
    const applied = await session.commit(choice, async captured => {
      feedback("Saving texture choice…"); await writeLocalTexturePack(captured?.local.bytes ?? null);
    });
    if (!applied) return;
    // Only the exact session-captured choice is applied after persistence succeeds.
    localPack = choice?.local ?? null; atlas = localPack?.atlas ?? originalAtlas; packNotice = "";
    showResourcePacks(localPack ? `Using ${localPack.pack.name}.` : "Using original textures.");
  }
  const failed = (error: unknown) => {
    use.hidden = true; selectedPreview.hidden = true; selectedPreview.replaceChildren(); renderPreview(localPack); previewLabel.textContent = "Preview";
    feedback(`This pack could not be opened. Your current textures are unchanged. ${error instanceof Error ? error.message : "Choose another compatible pack."}`, true);
  };
  input.addEventListener("change", () => {
    const file = input.files?.[0]; input.value = "";
    if (!visible() || resourceBusy) return;
    if (!file) { invalidate(); return; } feedback("Opening texture pack…");
    void session.import({ kind: 'json', file }, async (captured, signal) => {
      if (captured.file.size > MAX_PACK_BYTES) throw Error("Choose a texture pack of 8 MiB or smaller.");
      const bytes = new Uint8Array(await captured.file.arrayBuffer());
      if (signal.aborted) return;
      return { local: await prepareLocalPack(bytes), png: null };
    });
  });
  pngInput.addEventListener("change", () => {
    const file = pngInput.files?.[0]; pngInput.value = "";
    if (!visible() || resourceBusy) return;
    if (!file) { invalidate(); return; }
    const key = keySelect.value, name = pngName.value.trim();
    if (!textureKeys.includes(key) || !name || [...name].length > 80) { invalidate(); failed(Error("Choose an existing key and a name of 1 to 80 characters.")); return; }
    feedback("Opening PNG texture…");
    void session.import({ kind: 'png', file, key, name }, async (captured, signal) => {
      if (captured.file.size > MAX_TEXTURE_PNG_BYTES) throw Error("Choose a PNG of 8 MiB or smaller.");
      const bytes = new Uint8Array(await captured.file.arrayBuffer()); if (signal.aborted) return;
      // These fields are captured strings; controls are never reread after an asynchronous step.
      if (captured.key === undefined || captured.name === undefined) throw Error('PNG selection is incomplete.');
      const converted = await preparePngTexturePack(bytes, captured.key, captured.name, textureKeys, signal);
      if (signal.aborted) return;
      return { local: { pack: converted.pack, bytes: converted.bytes, atlas: buildAtlas(textureKeys, converted.pack.tiles) }, png: { key: captured.key, name: captured.name, pngSha256: converted.provenance.pngSha256, rgbaSha256: converted.provenance.rgbaSha256, provenance: converted.provenance } };
    });
  });
  renderPreview(localPack);
  if (message) feedback(message);
}

function showCreate(): void {
  leaveImport();
  const name = el("input", "mc-input");
  name.value = "My World";
  name.setAttribute("aria-label", "World name");
  const seed = el("input", "mc-input");
  seed.placeholder = "Leave blank for random";
  seed.setAttribute("aria-label", "Seed");
  let mode: GameMode = "creative";
  const modeButton = button("Game Mode: Creative", () => {
    mode = mode === "creative" ? "survival" : "creative";
    modeButton.textContent = `Game Mode: ${mode === "creative" ? "Creative" : "Survival"}`;
  });
  modeButton.dataset.testid = "mode";
  let animals = true;
  const animalsButton = button("Spawn Animals: On", () => {
    animals = !animals;
    animalsButton.textContent = `Spawn Animals: ${animals ? "On" : "Off"}`;
  });
  const field = (label: string, input: HTMLElement) => {
    const l = el("label", "field");
    l.append(el("span", "", label), input);
    return l;
  };
  const create = button("Create", () => {
    const text = seed.value.trim();
    const numericSeed = text ? seedFromString(text) : Math.floor(Math.random() * 2 ** 31);
    localStorage.removeItem(SAVE_KEY);
    startGame({ name: name.value.trim() || "My World", seed: numericSeed, mode, spawnAnimals: animals });
  }, "mc-button primary");
  create.dataset.testid = "create";
  app.replaceChildren(screen("create-screen", el("h2", "", "Create New World"), field("World Name", name), field("Seed", seed), modeButton, animalsButton, create, button("Cancel", showTitle)));
}

function showHelp(): void {
  leaveImport();
  const list = el("div", "help");
  list.innerHTML = `
    <h3>Computer</h3>
    <p><b>WASD</b> move · <b>Mouse</b> look · <b>Space</b> jump (double-tap to fly in Creative) · <b>Shift</b> sneak / fly down · <b>Ctrl</b> sprint</p>
    <p><b>Left click</b> break · <b>Right click</b> place · <b>Middle click</b> pick block · <b>1–9 / wheel</b> hotbar · <b>Q</b> drop one · <b>Ctrl+Q</b> drop stack</p>
    <p><b>E</b> inventory · <b>C</b> camera · <b>P</b> portfolio · <b>/</b> or <b>T</b> commands · <b>F3</b> debug · <b>Esc</b> pause</p>
    <h3>Touch</h3>
    <p><b>Left joystick</b> move · <b>Drag</b> right side to look · <b>Tap</b> place · <b>Hold</b> break</p>
    <p><b>⤒</b> jump · <b>✈</b> fly (Creative) · <b>⤓</b> sneak / fly down · <b>•••</b> inventory · <b>📷</b> camera · <b>🖼</b> portfolio</p>
    <h3>Education Edition features</h3>
    <p><b>Allow</b> / <b>Deny</b>: in Survival you can only build above Allow blocks, never above Deny blocks. <b>Border</b> blocks are unbreakable.</p>
    <p><b>Camera &amp; Portfolio</b>: <b>C</b> (📷) takes a photo, <b>P</b> (🖼) opens the portfolio, where you can caption, save or delete photos. Place a Camera from Creative inventory on a solid top face, then Activate Camera for a five-second tracking photo. Pausing or opening a screen freezes the timer; a cold load restores it idle.</p>
    <p><b>NPCs</b>: <code>/summon npc Name</code>; right click (tap) an NPC to talk. In Creative you can edit its name, dialogue and up to six ordered URL or local-command actions. Reader actions run on conversation enter, a button, or explicit close. Links always require a fresh click. Local command forms are listed in the editor; full native commands and World Builder permissions remain unsupported.</p>
    <h3>Crafting &amp; mobs</h3>
    <p>Survival inventory has a 2×2 crafting grid; right click a <b>Crafting Table</b> for 3×3. Pigs, sheep, chickens and adult cows roam grassland; left click to attack (sheep drop wool). Buckets collect and place one Water or Lava source at a time. Liquids stay in place. Water above or beside Lava turns it into Obsidian; use a Diamond Pickaxe to harvest it. Lava hurts on contact. Use an empty Bucket on an adult cow for milk. Hold use to drink milk and remove active effects.</p>
    <p>Survival death drops carried items and worn armor. Use <code>/gamerule keepInventory true</code> to keep them; this world rule is saved.</p>
    <h3>Commands</h3>
    <p>/gamemode creative|survival · /time set day|night|noon|midnight · /tp x y z · /give glass 64 · /summon pig|sheep|chicken|cow|zombie|spider|squid|npc · /gamerule doMobSpawning false · /seed</p>`;
  app.replaceChildren(screen("help-screen", el("h2", "", "How to Play"), list, button("Back", showTitle)));
}

function startGame(opts: { save?: SaveData; name?: string; seed?: number; mode?: GameMode; spawnAnimals?: boolean }): void {
  if (resourceBusy) return;
  leaveImport();
  importNotice = "";
  const generation = ++resourceGeneration;
  const original = localStorage.getItem(SAVE_KEY);
  app.replaceChildren();
  const loading = screen("loading-screen", el("h2", "", "Generating world…"));
  app.appendChild(loading);
  requestAnimationFrame(() => { void (async () => {
    const current=()=>generation===resourceGeneration&&localStorage.getItem(SAVE_KEY)===original;
    if(opts.save&&!opts.save.bookOwnershipIssues?.length&&hasWorldBookPhotos(opts.save)){
      try { await validateWorldBookImages(opts.save,current); }
      catch(error){if(!current())return;opts.save={...opts.save,bookOwnershipIssues:[{path:"book photos",reason:error instanceof Error?error.message:"Book photo decode failed"}]};}
    }
    if(!current())return;
    game = new Game(app, atlas, {
      name: opts.save?.name ?? opts.name ?? "My World",
      seed: opts.save?.seed ?? opts.seed ?? 0,
      mode: opts.save?.mode ?? opts.mode ?? "creative",
      touch,
      spawnAnimals: opts.spawnAnimals,
      save: opts.save,
    }, { onPause: showPause, onDeath: showDeath, onPortalTravel: travelThroughPortal });
    loading.remove();
    game.start();
    if (game.dead) showDeath();
  })(); });
}

function travelThroughPortal(source:Game,ticket:PortalContactTicket):void {
  if(resourceBusy||game!==source)return;
  const generation=resourceGeneration,trip=source.preparePortalTravel(ticket,atlas);
  if(!trip)return;
  const loading=screen("loading-screen",el("h2","","Travelling through portal…"));app.appendChild(loading);
  const started=performance.now(),unchanged=()=>game===source&&resourceGeneration===generation&&!resourceBusy;
  const frame=()=>{
    try{
      if(!unchanged()||performance.now()-started>30000){trip.cancel();loading.remove();return;}
      if(!trip.prepareFrame()){requestAnimationFrame(frame);return;}
      if(trip.commit(unchanged)){game=trip.target;game.save();}
      else trip.cancel();
      loading.remove();
    }catch{trip.cancel();loading.remove();}
  };
  requestAnimationFrame(frame);
}

function overlay(className: string, ...children: HTMLElement[]): HTMLElement {
  const s = screen(`overlay ${className}`, ...children);
  app.appendChild(s);
  return s;
}

/** Reveal updated recovery feedback inside the existing scrollable menu without moving focus. */
function showSaveStatus(status: HTMLElement, message: string): void {
  status.textContent = message;
  status.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function showPause(): void {
  if (!game) return;
  const g = game;
  const close = () => {
    document.removeEventListener("keydown", onKey);
    s.remove();
    g.resume();
  };
  const modeButton = button(`Game Mode: ${g.mode === "creative" ? "Creative" : "Survival"}`, () => {
    g.setMode(g.mode === "creative" ? "survival" : "creative");
    modeButton.textContent = `Game Mode: ${g.mode === "creative" ? "Creative" : "Survival"}`;
  });
  const distance = el("input", "mc-range");
  distance.type = "range";
  distance.min = "2";
  distance.max = "12";
  distance.value = String(g.renderer.renderDistance);
  distance.setAttribute("aria-label", "Render distance");
  const distanceLabel = el("span", "", `Render Distance: ${g.renderer.renderDistance} chunks`);
  distance.addEventListener("input", () => {
    g.renderer.renderDistance = Number(distance.value);
    distanceLabel.textContent = `Render Distance: ${distance.value} chunks`;
  });
  const field = el("label", "field");
  field.append(distanceLabel, distance);
  let disposeModel:(()=>void)|null=null;
  const exportModel=button('Export 3D model',()=>{
    if(game!==g||resourceBusy||disposeModel)return;
    const generation=resourceGeneration,selectedAtlas=atlas;
    s.hidden=true;
    disposeModel=showModelExport(app,{
      initial:{min:{x:Math.floor(g.body.position.x)-2,y:Math.max(0,Math.min(WORLD_HEIGHT-4,Math.floor(g.body.position.y)-1)),z:Math.floor(g.body.position.z)-2},size:{x:4,y:4,z:4}},
      current:()=>game===g&&resourceGeneration===generation&&atlas===selectedAtlas&&!resourceBusy&&g.paused&&s.isConnected,
      onClose:()=>{disposeModel=null;if(game===g&&s.isConnected){s.hidden=false;exportModel.focus();}},
      services:{prepare(bounds){
        if(localPack!==null)throw Error('This export uses original app textures only. To choose them, save and return to the title, open Resource Packs, select Use original textures, then reopen the world. Your current pack is unchanged.');
        if(game!==g||resourceGeneration!==generation||atlas!==selectedAtlas||resourceBusy)throw Error('The world or textures changed. Reopen the model export.');
        const captured=g.prepareStaticModel(bounds),texture=snapshotOriginalAtlas(selectedAtlas);
        return{input:{region:captured.snapshot,atlas:texture,daylight:captured.daylight},current:()=>captured.current()&&game===g&&resourceGeneration===generation&&atlas===selectedAtlas&&localPack===null&&!resourceBusy};
      },build:defaultModelBuilder,download:downloadBlob},
    });
  });
  const saveStatus = el("p", "save-status"); saveStatus.setAttribute("role", "alert");
  const s = overlay(
    "pause-screen",
    el("h2", "", "Game Menu"),
    button("Back to Game", close, "mc-button primary"),
    modeButton,
    exportModel,
    field,
    button("Save & Quit to Title", () => {
      if (!g.stop()) { showSaveStatus(saveStatus, g.saveError); return; }
      document.removeEventListener("keydown", onKey);
      game = null;
      showTitle();
    }),
    button("Export world backup", () => { g.exportSaveBackup(); showSaveStatus(saveStatus, "Backup download requested. Keep the downloaded file before leaving."); }),
    saveStatus,
  );
  const onKey = (e: KeyboardEvent) => {
    if (e.code === "Escape" && s.isConnected && !s.hidden) {
      document.removeEventListener("keydown", onKey);
      close();
    }
  };
  setTimeout(() => document.addEventListener("keydown", onKey), 0);
}

function showDeath(): void {
  if (!game || app.querySelector(".death-screen")) return;
  const g = game;
  let respawning=false;
  const status = el("p", "save-status"); status.setAttribute("role", "alert");
  const respawnButton=button("Respawn",()=>{
    if(respawning)return;
    if(g.world.dimension!=="nether"){
      if(!g.respawn()){showSaveStatus(status,g.deathError||"Respawn could not complete. Your items remain preserved.");return;}
      s.remove();return;
    }
    if(resourceBusy||game!==g){showSaveStatus(status,"The world changed. Retry from its current menu.");return;}
    respawning=true;respawnButton.disabled=true;
    const generation=resourceGeneration,trip=g.prepareOverworldRespawn(atlas);
    const failed=(message:string)=>{trip?.cancel();respawning=false;respawnButton.disabled=false;showSaveStatus(status,message);};
    if(!trip){failed(g.deathError||"No safe Overworld respawn could be prepared. Your world and items remain preserved; retry or export a backup.");return;}
    showSaveStatus(status,"Preparing a safe Overworld respawn…");
    const started=performance.now(),unchanged=()=>game===g&&resourceGeneration===generation&&!resourceBusy;
    const frame=()=>{
      try{
        if(!unchanged()){failed("Respawn cancelled because the world changed. Your world and items remain preserved.");return;}
        if(performance.now()-started>30000){failed("Overworld terrain is not ready. Your world and items remain preserved; retry or export a backup.");return;}
        if(!trip.prepareFrame()){requestAnimationFrame(frame);return;}
        if(!trip.commit(unchanged)){failed("Respawn could not complete. Your world and items remain preserved; retry or export a backup.");return;}
        game=trip.target;respawning=false;s.remove();
        if(!game.save())game.hud.message("Respawned in the Overworld, but the browser save failed. Open the menu to export a backup before leaving.");
      }catch{failed("Overworld respawn failed. Your world and items remain preserved; retry or export a backup.");}
    };
    requestAnimationFrame(frame);
  },"mc-button primary");
  const s = overlay("death-screen", el("h2", "", "You died!"),respawnButton, button("Title Screen", () => {
    if(respawning){showSaveStatus(status,"Respawn is being prepared. Your world and items remain preserved.");return;}
    if (!g.stop()) { showSaveStatus(status, g.saveError); return; }
    game = null;
    showTitle();
  }), button("Export world backup", () => {
    if(respawning){showSaveStatus(status,"Respawn is being prepared. Retry the backup afterward.");return;}
    g.exportSaveBackup(); showSaveStatus(status, "Backup download requested. Keep the downloaded file before leaving.");
  }), status);
  if (g.deathError) showSaveStatus(status, g.deathError);
}

// Test / automation hook: lets end-to-end tests observe and drive the game deterministically.
declare global {
  interface Window {
    __craft: { readonly game: Game | null; readonly atlas: TextureAtlas; readonly textureImportDiagnostics: ReturnType<typeof textureInflateDiagnostics>[]; readonly texturePack: { name: string; contentSha256: string; applied: number; fallback: number } | null; startGame: typeof startGame; blockId: typeof blockId; blockName: (id: number) => string; stackId: typeof stackId; touch: boolean };
  }
}
window.__craft = {
  get game() {
    return game;
  },
  get atlas() { return atlas; },
  get textureImportDiagnostics() { return textureImports.recentDiagnostics.map(textureInflateDiagnostics); },
  get texturePack() { return localPack ? { name: localPack.pack.name, contentSha256: localPack.pack.contentSha256, applied: localPack.atlas.report.appliedKeys.length, fallback: localPack.atlas.report.fallbackKeys.length } : null; },
  startGame,
  blockId,
  blockName: (id: number) => tryBlockById(id)?.name ?? "?",
  stackId,
  touch,
};

async function bootstrap(): Promise<void> {
  app.replaceChildren(screen("loading-screen", el("h2", "", "Loading textures…")));
  try {
    const bytes = await readLocalTexturePack();
    if (bytes) { localPack = await prepareLocalPack(bytes); atlas = localPack.atlas; }
  } catch { packNotice = "Your local texture pack could not be loaded. Using original textures; import it again or reset it in Resource Packs."; }
  showTitle();
}
void bootstrap();
