import './style.css';
import { Game } from './engine/Game';

function showError(msg: string): void {
  let box = document.getElementById('err-box');
  if (!box) {
    box = document.createElement('pre');
    box.id = 'err-box';
    box.style.cssText = 'position:fixed;left:0;right:0;top:0;max-height:60vh;overflow:auto;margin:0;padding:12px 16px;background:rgba(120,0,0,0.92);color:#fff;font:12px/1.4 ui-monospace,Consolas,monospace;z-index:99999;white-space:pre-wrap;';
    document.body.appendChild(box);
  }
  box.textContent += msg + '\n';
}

window.addEventListener('error', (e) => showError('Error: ' + e.message + (e.error && e.error.stack ? '\n' + e.error.stack : '')));
window.addEventListener('unhandledrejection', (e) => showError('Promise: ' + String(e.reason)));

try {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const ui = document.getElementById('ui') as HTMLElement;
  const game = new Game(canvas, ui);
  game.start();
  (window as unknown as { __game: Game }).__game = game;
} catch (e) {
  const err = e as Error;
  showError('Startup failed: ' + err.message + '\n' + (err.stack || ''));
}
