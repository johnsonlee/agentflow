Chat text size is an app UI preference. The 13/16/20/24 pixel options are app choices, not calibrated Minecraft Education presets. The official Education accessibility documentation describes chat text styling: https://edusupport.minecraft.net/hc/en-us/articles/360061503031-Accessibility-Features

Open Chat, then Text size. The labeled native select changes existing and new chat lines. Input/control text remains at least 16px to support mobile editing. Reset restores the 13px chat-line default. Escape closes settings and returns focus to the unchanged chat draft; another Escape closes Chat. Settings never submits or replays commands.

Only craft.ui.chat-text.v1 is persisted. Missing/corrupt/denied storage defaults to 13px; write refusal preserves the current session size and displays a status. World data and save schemas are untouched. Game cleanup disposes chat listeners without resuming input.

This source draft has not been compiled, tested or browser validated. Native keyboard/tab/select and touch panning, 390x844/915x412 reachability, final-SHA rendering and independent raw review remain required. This does not implement narration, TTS, Immersive Reader, general UI scaling or complete Education accessibility/native equivalence.
