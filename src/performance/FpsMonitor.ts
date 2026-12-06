export class FpsMonitor {
  fps = 60;
  frameMs = 16.7;
  private acc = 0;
  private frames = 0;
  private timeAcc = 0;

  /** Call every frame with the raw delta in seconds. Returns true when a new sample was produced. */
  tick(dt: number): boolean {
    this.acc += dt;
    this.frames++;
    this.timeAcc += dt;
    if (this.timeAcc >= 0.5) {
      this.fps = this.frames / this.timeAcc;
      this.frameMs = (this.timeAcc / this.frames) * 1000;
      this.frames = 0;
      this.timeAcc = 0;
      return true;
    }
    return false;
  }
}
