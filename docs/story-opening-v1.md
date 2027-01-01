# PROJECT: KETER — Opening Scenario v1

Status: working scenario specification. This document does not authorize changes to the main branch.

## Player-facing flow

The main-menu action **НАЧАТЬ ИГРУ** starts the game directly. There is no separate chapter card or intermediate confirmation screen.

### Scene 01 — Последний спуск

**Confirmed premise from the project owner:**
1. The player begins inside a cargo elevator at the surface facility.
2. The elevator doors close and the elevator begins descending underground.
3. During the descent, the elevator suddenly drops/falls.
4. The player loses consciousness.
5. The player wakes up in sector D-12.

**Implementation beats to build:**
- Establish the elevator interior before movement: industrial ambience, control panel, door mechanism.
- Close and lock the doors.
- Begin a controlled descent with floor/level indicators and mechanical audio.
- Introduce a short malfunction cue (light interruption, vibration, abnormal elevator sound).
- Trigger the sudden fall: camera movement, impact audio, emergency lighting and loss of control.
- Fade to black and transition into the existing D-12 gameplay scene.

### Scene 02 — Пробуждение в D-12

**Current proposal — pending owner approval:**
- Fade in from black with muffled audio and unstable emergency lighting.
- Player regains control inside/near the damaged elevator.
- The player can inspect the immediate surroundings before leaving.
- Avoid introducing monsters, chase sequences, or unapproved lore.

### Scene 03 — Первый выход в сектор

**Current proposal — pending owner approval:**
- The player exits the elevator into the first D-12 corridor.
- Establish the sector through environmental storytelling, signage, sound and lighting.
- Keep the route readable and preserve free exploration.

### Scene 04 — Первое препятствие

**Current proposal — pending owner approval:**
- Introduce the first access-controlled door and nearby side spaces.
- Any keycard, terminal, phone message, document, or objective must be approved as part of the story before it becomes canon.
- Do not invent the cause of the incident or the fate of staff.

## Narrative and production constraints

- Psychological horror through atmosphere, sound, lighting, environmental detail and uncertainty.
- No monsters or chase sequences unless explicitly approved by the project owner.
- Do not add new plot facts, character motives, incident explanations, or endings without approval.
- Keep the existing game world and gameplay intact while implementing the opening.
- Preserve the rule that **НАЧАТЬ ИГРУ** enters the game immediately; the elevator sequence is the opening gameplay/cinematic, not an extra menu step.

## Implementation order

1. Build and validate the elevator opening sequence.
2. Connect the fall blackout to the existing D-12 wake-up/gameplay state.
3. Add the first corridor transition only after the owner approves its exact beats.
4. Test desktop and mobile web layouts and controls.
