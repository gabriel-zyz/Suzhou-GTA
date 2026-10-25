/** Keyboard state keyed by KeyboardEvent.code. */
export class Input {
  private readonly down = new Set<string>();
  private readonly pressed = new Set<string>();

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.down.add(e.code);
      this.pressed.add(e.code);
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    // Mouse buttons as 'Mouse0' (left), 'Mouse2' (right), once the pointer is locked to the view
    // (until then a click is what locks it); the right button's menu never comes up over the game.
    window.addEventListener('mousedown', (e) => {
      if (!document.pointerLockElement) return;
      this.down.add(`Mouse${e.button}`);
      this.pressed.add(`Mouse${e.button}`);
    });
    window.addEventListener('mouseup', (e) => this.down.delete(`Mouse${e.button}`));
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('blur', () => this.down.clear());
  }

  isDown(...codes: string[]): boolean {
    return codes.some((c) => this.down.has(c));
  }

  /** True once per key press. */
  consume(code: string): boolean {
    return this.pressed.delete(code);
  }

  /** Lets go of every key (the title is up, ISSUES P50: the keys are the menu's, not the player's). */
  clear(): void {
    this.down.clear();
    this.pressed.clear();
  }

  /** Call at the end of each frame so stale presses don't linger. */
  endFrame(): void {
    this.pressed.clear();
  }
}
