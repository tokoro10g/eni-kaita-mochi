import './style.css';
import { MochiGame } from './game';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
if (canvas) {
  const game = new MochiGame(canvas);
  game.init();
}
