import type { Mochi, ThroatNode } from './types';
import { BOY_LAYOUT } from './boySprite';
import { hashSigned } from './sketchDraw';

export const THROAT_NODE_COUNT = 7;

export class ThroatModel {
  public nodes: ThroatNode[] = [];
  public centerX: number;
  public topY: number;
  public bottomY: number;
  public peristalsisPhase = 0;

  constructor() {
    this.centerX = BOY_LAYOUT.throatCenterX;
    this.topY = BOY_LAYOUT.throatTopY;
    this.bottomY = BOY_LAYOUT.throatBottomY;
    this.reset();
  }

  reset(): void {
    this.nodes = [];
    this.peristalsisPhase = 0;
    const span = this.bottomY - this.topY;
    for (let i = 0; i < THROAT_NODE_COUNT; i++) {
      const t = i / (THROAT_NODE_COUNT - 1);
      // Slightly wider funnel at top (mouth entry), consistent comfortable passage down throat
      const baseHalfWidth = i === 0 ? 31 : i === 1 ? 25 : 22;
      this.nodes.push({
        y: this.topY + span * t,
        baseHalfWidth,
        currentHalfWidth: baseHalfWidth,
        wallVel: 0,
        peristalsisOffset: 0,
      });
    }
  }

  /**
   * Advances elastic throat walls, peristalsis wave, and applies forces to mochi inside throat.
   * Returns true if any mochi is currently stuck/stagnating in the throat.
   */
  update(
    dt: number,
    mochis: Mochi[],
    isPouringTea: boolean,
    onEnterStomach: (m: Mochi) => void
  ): { hasThroatMochi: boolean; maxStuckRatio: number } {
    // Advance peristalsis wave (travels top -> bottom)
    this.peristalsisPhase += dt * 3.4;

    const throatMochis = mochis.filter((m) => m.state === 'throat');

    // 1. Compute target displacement for each throat node from mochi inside it
    const springK = 52;
    const damping = 9.5;

    for (let i = 0; i < this.nodes.length; i++) {
      const node = this.nodes[i];
      // Peristalsis wave: travels downward with index i
      const wave = Math.sin(this.peristalsisPhase - i * 0.85);
      node.peristalsisOffset = wave * 3.2;

      const restHalf = node.baseHalfWidth + node.peristalsisOffset;

      // Find widest mochi overlapping this node vertically
      let requiredHalf = restHalf;
      for (const m of throatMochis) {
        const dy = Math.abs(m.y - node.y);
        const reach = m.radius * 1.15 + 10;
        if (dy < reach) {
          const factor = Math.cos((dy / reach) * (Math.PI * 0.5));
          const needed = m.radius * 0.94 * factor + 3;
          if (needed > requiredHalf) {
            requiredHalf = needed;
          }
        }
      }

      // Spring physics toward target width (max stretch capped so it looks comical but readable)
      const targetHalf = Math.min(54, requiredHalf);
      const force = (targetHalf - node.currentHalfWidth) * springK;
      node.wallVel += force * dt;
      node.wallVel *= Math.exp(-damping * dt);
      node.currentHalfWidth += node.wallVel * dt;
      node.currentHalfWidth = Math.max(12, Math.min(56, node.currentHalfWidth));
    }

    // 2. Apply forces to each mochi inside the throat
    // Sort bottom-to-top so lower mochi block upper mochi naturally
    throatMochis.sort((a, b) => b.y - a.y);

    let maxStuckRatio = 0;
    // Only fan mochi left/right at the mouth when the throat entrance is ACTUALLY clogged,
    // so normal/narrow mochi flow down continuously at high frequency!
    let entranceClogged = false;
    let backupOrder = 0;
    const backupLanePattern = [0, -1, 1];

    for (let idx = 0; idx < throatMochis.length; idx++) {
      const m = throatMochis[idx];

      // Determine if this mochi is genuinely waiting behind a clog at the mouth entrance
      const isBackedUpAtMouth =
        idx > 0 && entranceClogged && m.y < this.topY + 8;

      let targetX = this.centerX;
      let backupRow = 0;
      if (isBackedUpAtMouth) {
        const slot = backupOrder++;
        backupRow = Math.floor(slot / 3);
        const lane = backupLanePattern[slot % 3];
        const spread = Math.min(30, BOY_LAYOUT.mouthWidth * 0.31);
        targetX = BOY_LAYOUT.mouthCenterX + lane * spread;
      }

      const dxTarget = targetX - m.x;
      m.vx += dxTarget * 28 * dt;
      m.vx *= Math.exp(-9.5 * dt);
      m.x += m.vx * dt;

      // Find nearest throat node
      const normT = Math.max(
        0,
        Math.min(1, (m.y - this.topY) / (this.bottomY - this.topY))
      );
      const nodeFloat = normT * (this.nodes.length - 1);
      const i0 = Math.floor(nodeFloat);
      const i1 = Math.min(this.nodes.length - 1, i0 + 1);
      const frac = nodeFloat - i0;
      const n0 = this.nodes[i0];
      const n1 = this.nodes[i1];

      const restHalf =
        n0.baseHalfWidth * (1 - frac) + n1.baseHalfWidth * frac;
      const waveVal = Math.sin(this.peristalsisPhase - nodeFloat * 0.85);

      // Displacement = how much wider the mochi's HORIZONTAL half-width is than the throat
      const excessWidth = Math.max(0, m.radius - restHalf);

      // Brisk gravity + peristalsis so appropriately-sized mochi drop continuously and snappily!
      const gravity = 360;
      const peristalsisPush = (waveVal > 0 ? waveVal * 115 : 25) + 55;

      // Friction:
      // - If narrower than the throat (excessWidth === 0, e.g. tall skinny mochi): minimal drag, never falsely jams!
      // - If wider than the throat (excessWidth > 0): scales strongly with wall squeeze, irregularity, and kinako.
      const teaFrictionMult = isPouringTea ? 0.22 : 1.0;
      let squeezeFriction: number;
      if (excessWidth <= 0.2) {
        squeezeFriction = (m.isKinako ? 95 : 15) * teaFrictionMult;
      } else {
        const irrFactor = 1 + Math.min(2.0, m.irregularity - 1) * 0.55;
        const kinakoFactor = m.isKinako ? 2.0 : 1.0;
        squeezeFriction =
          (22 + Math.pow(excessWidth, 1.45) * 16.5) *
          irrFactor *
          kinakoFactor *
          teaFrictionMult;
      }

      // Extra downward thrust from green tea stream
      const teaThrust = isPouringTea ? 300 : 0;

      // Net vertical acceleration
      const drive = gravity + peristalsisPush + teaThrust;
      let netAccel = drive - squeezeFriction;

      if (netAccel < 0) {
        // Friction overcomes drive -> mochi stalls/clogs
        m.vy *= Math.exp(-12 * dt);
        if (Math.abs(netAccel) < 40) {
          m.vy += 8 * dt;
        }
      } else {
        m.vy += netAccel * dt;
        const maxVy = isPouringTea
          ? 320
          : Math.max(26, 255 - excessWidth * 7.5);
        if (m.vy > maxVy) m.vy = maxVy;
      }

      // Mochi stacking:
      // - Backed up behind a clogged throat entrance: fan out in compact 3-wide ordered rows at mouth.
      // - Flowing inside throat: gentle spacing only when actually colliding with a slower lower mochi.
      if (idx > 0) {
        const lower = throatMochis[idx - 1];
        if (isBackedUpAtMouth) {
          const rowFloorY = this.topY - 8 - backupRow * 24;
          if (m.y > rowFloorY) {
            m.y += (rowFloorY - m.y) * Math.min(1, dt * 12);
          }
          if (m.vy > lower.vy) {
            m.vy = lower.vy;
          }
        } else {
          const minDist = Math.min(34, (m.radius + lower.radius) * 0.55);
          const dy = lower.y - m.y;
          if (dy < minDist) {
            const overlap = minDist - dy;
            m.y -= overlap * 0.45;
            lower.vy += Math.max(0, m.vy * 0.3) * dt * 10;
            if (m.vy > lower.vy) {
              m.vy = lower.vy;
            }
          }
        }
      }

      m.y += m.vy * dt;
      // Gently straighten orientation upright inside throat so vertical mochi align naturally
      m.angularVel *= Math.exp(-8 * dt);
      m.angle *= Math.exp(-6 * dt);
      m.angle += m.angularVel * dt;

      // Mark throat entrance clogged if a mochi in the upper throat is slow/stagnating
      if (m.y < this.topY + 56 && m.vy < 45) {
        entranceClogged = true;
      }

      // Check if mochi is stagnating (slow speed)
      if (m.vy < 18) {
        m.stuckTime += dt;
        const ratio = Math.min(1, m.stuckTime / 1.2);
        if (ratio > maxStuckRatio) maxStuckRatio = ratio;
      } else {
        m.stuckTime = Math.max(0, m.stuckTime - dt * 1.5);
      }

      // Did it pass into the stomach?
      if (m.y >= this.bottomY) {
        m.state = 'stomach';
        m.vy = Math.max(m.vy, 90);
        onEnterStomach(m);
      }
    }

    return {
      hasThroatMochi: throatMochis.length > 0,
      maxStuckRatio,
    };
  }

  /**
   * Draws the sketchy anatomical cross-section of the throat tube.
   * Stops cleanly at stomachRimY so throat flows seamlessly into the stomach interior!
   */
  draw(
    ctx: CanvasRenderingContext2D,
    isPouringTea: boolean,
    suffocation: number,
    boilFrame: number,
    stomachRimY: number
  ): void {
    const cx = this.centerX;
    const nodes = this.nodes;
    if (nodes.length < 2) return;

    // Effective visual bottom of throat: connect slightly into stomach rim so there is no gap
    const visualBottomY = Math.max(this.topY + 40, Math.min(this.bottomY, stomachRimY + 12));

    ctx.save();

    // Clip to topY..visualBottomY so throat doesn't dangle down inside the stomach balloon!
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, this.topY - 2, 360, visualBottomY - this.topY + 2);
    ctx.clip();

    // Inner throat cavity fill
    ctx.beginPath();
    ctx.moveTo(cx - nodes[0].currentHalfWidth, nodes[0].y);
    for (let i = 1; i < nodes.length; i++) {
      const prev = nodes[i - 1];
      const curr = nodes[i];
      const midY = (prev.y + curr.y) * 0.5;
      ctx.quadraticCurveTo(
        cx - prev.currentHalfWidth,
        prev.y,
        cx - (prev.currentHalfWidth + curr.currentHalfWidth) * 0.5,
        midY
      );
    }
    const last = nodes[nodes.length - 1];
    ctx.lineTo(cx - last.currentHalfWidth, last.y);
    ctx.lineTo(cx + last.currentHalfWidth, last.y);
    for (let i = nodes.length - 1; i >= 1; i--) {
      const prev = nodes[i];
      const curr = nodes[i - 1];
      const midY = (prev.y + curr.y) * 0.5;
      ctx.quadraticCurveTo(
        cx + prev.currentHalfWidth,
        prev.y,
        cx + (prev.currentHalfWidth + curr.currentHalfWidth) * 0.5,
        midY
      );
    }
    ctx.lineTo(cx + nodes[0].currentHalfWidth, nodes[0].y);
    ctx.closePath();

    // Throat interior color (matches stomach pink seamlessly!)
    ctx.fillStyle =
      suffocation > 65
        ? 'rgba(222, 136, 158, 0.92)'
        : '#fae1dd';
    ctx.fill();

    // Green tea flowing inside the throat when tea button is held!
    if (isPouringTea) {
      ctx.save();
      ctx.clip();
      ctx.fillStyle = 'rgba(116, 196, 98, 0.42)';
      ctx.fillRect(cx - 60, this.topY, 120, visualBottomY - this.topY + 4);

      // Sketchy flowing green vertical streamlines
      ctx.strokeStyle = 'rgba(72, 152, 60, 0.68)';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      for (let s = -2; s <= 2; s++) {
        const sx = cx + s * 8 + hashSigned(boilFrame * 7 + s * 11) * 1.5;
        ctx.beginPath();
        ctx.moveTo(sx, this.topY);
        ctx.lineTo(sx + hashSigned(boilFrame * 13 + s) * 3, visualBottomY + 4);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Sketchy left & right tube walls (stopping cleanly at stomach rim)
    ctx.strokeStyle = '#753333';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';

    for (const side of [-1, 1]) {
      ctx.beginPath();
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const j = hashSigned(boilFrame * 17 + i * 23 + side * 5) * 1.1;
        const x = cx + side * n.currentHalfWidth + j;
        const y = n.y;
        if (i === 0) ctx.moveTo(x, y);
        else {
          const prev = nodes[i - 1];
          const px = cx + side * prev.currentHalfWidth;
          const midX = (px + x) * 0.5;
          const midY = (prev.y + y) * 0.5;
          ctx.quadraticCurveTo(px, prev.y, midX, midY);
        }
      }
      const end = nodes[nodes.length - 1];
      ctx.lineTo(cx + side * end.currentHalfWidth, end.y);
      ctx.stroke();
    }

    ctx.restore();

    // Hand-drawn label "のど" rotated 90 degrees right in the center of the throat
    const midY = (this.topY + visualBottomY) * 0.5;
    ctx.save();
    ctx.translate(cx, midY);
    ctx.rotate(Math.PI / 2);
    ctx.font = '18px Yomogi, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(255, 245, 244, 0.82)';
    ctx.strokeText('のど', 0, 0);
    ctx.fillStyle = 'rgba(117, 51, 51, 0.72)';
    ctx.fillText('のど', 0, 0);
    ctx.restore();

    ctx.restore();
  }
}
