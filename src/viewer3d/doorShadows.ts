/** Which shadow maps must be drawn again after a frame. */
export interface ShadowRefresh {
  /** The sun's shadow map (cheap: one picture). */
  readonly sun: boolean;
  /** The lamps' shadow maps (expensive: six pictures per lamp). */
  readonly lamps: boolean;
}

/**
 * Keeps shadows in step with swinging doors. The sun's shadow follows the leaf while it moves. Lamp shadows
 * are drawn only after real changes (six pictures per lamp), so they are drawn again once the door has
 * stopped: a closed door then keeps the lamp light in its room, an opened one lets it out into the hall.
 */
export class DoorShadowWatch {
  private moving = false;
  /** The sun's shadow is still the one from before a slow movement. */
  private sunWaits = false;

  /**
   * Call once per frame with whether a door moved in that frame. `slowly`: something that takes seconds, on a
   * device where the sun's picture of the whole house costs a frame or two. Drawn eight times a second it would
   * make the movement stutter, so there the sun's shadow follows at the end, too – and not before the view
   * rests (`resting`), or the last step would hesitate.
   */
  update(doorMoved: boolean, slowly = false, resting = true): ShadowRefresh | null {
    if (doorMoved) {
      this.moving = true;
      this.sunWaits = slowly;
      return { sun: !slowly, lamps: false };
    }
    const stopped = this.moving;
    const sun = this.sunWaits ? resting : stopped;
    if (!stopped && !sun) return null;
    this.moving = false;
    if (sun) this.sunWaits = false;
    return { sun, lamps: stopped };
  }
}
