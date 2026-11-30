import { t } from '../i18n/index.js';

const TEAM_COLORS = ['#333333', '#FF3333', '#33FF33', '#3333FF'];

class CachedText {
  constructor(size, color, stroke = false, strokeColor = '#000000') {
    this.size = size;
    this.color = color;
    this.stroke = stroke;
    this.strokeColor = strokeColor;
    this.value = '';
    this.scale = 1;
    this.dirty = true;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d');
  }

  setValue(value) {
    const str = String(value ?? '');
    if (this.value !== str) {
      this.value = str;
      this.dirty = true;
    }
  }

  setSize(size) {
    if (this.size !== size) {
      this.size = size;
      this.dirty = true;
    }
  }

  setScale(scale) {
    if (this.scale !== scale) {
      this.scale = scale;
      this.dirty = true;
    }
  }

  render() {
    if (!this.dirty) return this.canvas;
    this.dirty = false;
    const font = `700 ${this.size}px Ubuntu, sans-serif`;
    const ctx = this.ctx;
    ctx.font = font;
    const pad = Math.floor(0.2 * this.size);
    const width = Math.max(1, Math.ceil((ctx.measureText(this.value).width + 8) * this.scale));
    const height = Math.max(1, Math.ceil((this.size + pad + 4) * this.scale));
    this.canvas.width = width;
    this.canvas.height = height;
    ctx.font = font;
    ctx.scale(this.scale, this.scale);
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = this.strokeColor;
    ctx.fillStyle = this.color;
    if (this.stroke) ctx.strokeText(this.value, 4, this.size);
    ctx.fillText(this.value, 4, this.size);
    return this.canvas;
  }
}

export class GameRenderer {
  constructor(canvas, world, settings, skinResolver = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.world = world;
    this.settings = settings;
    this.skinResolver = skinResolver;
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.skinCache = new Map();
    this.scoreCache = new CachedText(24, '#FFFFFF');
    this.leaderboardCanvas = null;
    this.bgImage = new Image();
    this.bgImage.src = 'img/background.png';
    this.overlayAlpha = 1;
    this.lastFrameTime = Date.now();
  }

  resize() {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = this.width;
    this.canvas.height = this.height;
  }

  getSkinRenderInfo(cell) {
    if (
      !this.settings.skinsEnabled ||
      !this.skinResolver ||
      cell.isVirus ||
      cell.isFood ||
      cell.isEjected
    ) {
      return null;
    }
    const resolved = this.skinResolver.resolveCellSkin(cell);
    if (!resolved?.url) return null;

    let img = this.skinCache.get(resolved.url);
    if (!img) {
      img = new Image();
      img.referrerPolicy = 'no-referrer';
      if (resolved.fallbackUrl) {
        img.onerror = () => {
          if (img.src !== resolved.fallbackUrl) {
            this.skinResolver.markFallback(resolved.url, resolved.fallbackUrl);
            img.src = resolved.fallbackUrl;
            return;
          }
          img.onerror = null;
        };
      }
      img.src = resolved.url;
      this.skinCache.set(resolved.url, img);
    }
    return {
      image: img.complete && img.naturalWidth > 0 ? img : null,
      color: resolved.color,
    };
  }

  rebuildLeaderboard() {
    const entries = this.world.leaderboard;
    const teamScores = this.world.teamScores;
    if (!teamScores && (!entries || entries.length === 0)) {
      this.leaderboardCanvas = null;
      return;
    }
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const height = teamScores ? 240 : 60 + 24 * Math.min(entries.length, 10);
    const scale = Math.min(200, 0.3 * this.width) / 200;
    canvas.width = Math.ceil(200 * scale);
    canvas.height = Math.ceil(height * scale);
    ctx.scale(scale, scale);

    ctx.globalAlpha = 0.4;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, 200, height);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 30px Ubuntu, sans-serif';
    const title = t('leaderboard');
    ctx.fillText(title, 100 - ctx.measureText(title).width / 2, 40);

    if (teamScores) {
      let startAngle = 0;
      for (let i = 0; i < teamScores.length; i++) {
        const endAngle = startAngle + teamScores[i] * Math.PI * 2;
        ctx.fillStyle = TEAM_COLORS[i + 1] || '#CCCCCC';
        ctx.beginPath();
        ctx.moveTo(100, 140);
        ctx.arc(100, 140, 80, startAngle, endAngle, false);
        ctx.closePath();
        ctx.fill();
        startAngle = endAngle;
      }
    } else {
      ctx.font = '700 20px Ubuntu, sans-serif';
      const limit = Math.min(entries.length, 10);
      for (let i = 0; i < limit; i++) {
        const item = entries[i];
        let label = this.settings.namesEnabled
          ? item.name || t('unnamed_cell')
          : t('unnamed_cell');
        ctx.fillStyle = item.isSelf ? '#FFAAAA' : '#FFFFFF';
        label = `${item.rank}. ${label}`;
        const textWidth = ctx.measureText(label).width;
        const y = 70 + 24 * i;
        if (textWidth > 190) {
          ctx.fillText(label, 10, y, 180);
        } else {
          ctx.fillText(label, (200 - textWidth) / 2, y);
        }
      }
    }

    this.leaderboardCanvas = canvas;
  }

  getViewZoom() {
    return Math.max(this.height / 1080, this.width / 1920) * this.world.camera.zoom;
  }

  screenToWorld(clientX, clientY) {
    const cam = this.world.camera;
    return {
      x: (clientX - this.width / 2) / cam.scale + cam.x,
      y: (clientY - this.height / 2) / cam.scale + cam.y,
    };
  }

  drawFrame(now, isOverlayVisible) {
    const ctx = this.ctx;
    const cam = this.world.camera;
    const owned = this.world.ownedCells;

    if (owned.length > 0) {
      let sumX = 0;
      let sumY = 0;
      let totalSize = 0;
      for (const cell of owned) {
        cell.updatePos(now);
        sumX += cell.x;
        sumY += cell.y;
        totalSize += cell.size;
      }
      const avgX = sumX / owned.length;
      const avgY = sumY / owned.length;
      const targetScale = Math.pow(Math.min(64 / totalSize, 1), 0.4) * this.getViewZoom();
      cam.scale = (9 * cam.scale + targetScale) / 10;
      cam.targetX = avgX;
      cam.targetY = avgY;
      cam.targetScale = cam.scale;
      cam.x = (cam.x + avgX) / 2;
      cam.y = (cam.y + avgY) / 2;
    } else {
      cam.x = (5 * cam.x + cam.targetX) / 6;
      cam.y = (5 * cam.y + cam.targetY) / 6;
      cam.scale = (9 * cam.scale + cam.targetScale * this.getViewZoom()) / 10;
    }

    // Background & grid
    ctx.fillStyle = this.settings.darkTheme ? '#111111' : '#F2FBFF';
    ctx.fillRect(0, 0, this.width, this.height);
    this.drawGrid(ctx, cam);

    // Sort cells by size
    this.world.cells.sort((a, b) =>
      a.size === b.size ? a.id - b.id : a.size - b.size,
    );

    ctx.save();
    ctx.translate(this.width / 2, this.height / 2);
    ctx.scale(cam.scale, cam.scale);
    ctx.translate(-cam.x, -cam.y);

    this.drawBorder(ctx);

    // Dying cells animation
    for (let i = this.world.dyingCells.length - 1; i >= 0; i--) {
      const cell = this.world.dyingCells[i];
      const tPos = cell.updatePos(now);
      if (tPos >= 1) {
        this.world.dyingCells.splice(i, 1);
      } else {
        this.drawCell(ctx, cell, now, 1 - tPos);
      }
    }

    for (const cell of this.world.cells) {
      this.drawCell(ctx, cell, now, 1);
    }

    ctx.restore();

    // Leaderboard overlay
    if (this.leaderboardCanvas) {
      ctx.drawImage(
        this.leaderboardCanvas,
        this.width - this.leaderboardCanvas.width - 10,
        10,
      );
    }

    // Score box
    this.world.maxScore = Math.max(this.world.maxScore, this.world.totalScore);
    if (this.world.maxScore > 0) {
      this.scoreCache.setValue(`${t('score')}: ${Math.floor(this.world.maxScore / 100)}`);
      const scoreImg = this.scoreCache.render();
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = '#000000';
      ctx.fillRect(10, this.height - 44, scoreImg.width + 10, 34);
      ctx.globalAlpha = 1;
      ctx.drawImage(scoreImg, 15, this.height - 39);
    }

    // Overlay fade
    const dt = now - this.lastFrameTime;
    this.lastFrameTime = now;
    if (isOverlayVisible) {
      this.overlayAlpha = Math.min(1, this.overlayAlpha + dt / 2000);
    } else {
      this.overlayAlpha = Math.max(0, this.overlayAlpha - dt / 300);
    }
    if (this.overlayAlpha > 0) {
      ctx.fillStyle = '#000000';
      ctx.globalAlpha = 0.5 * this.overlayAlpha;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.globalAlpha = 1;
    }
  }

  drawGrid(ctx, cam) {
    ctx.save();
    ctx.strokeStyle = this.settings.darkTheme ? '#AAAAAA' : '#000000';
    ctx.globalAlpha = 0.2 * Math.min(cam.scale, 1);
    const w = this.width / cam.scale;
    const h = this.height / cam.scale;
    for (let x = (-cam.x + w / 2) % 50; x < w; x += 50) {
      ctx.beginPath();
      ctx.moveTo(x * cam.scale - 0.5, 0);
      ctx.lineTo(x * cam.scale - 0.5, this.height);
      ctx.stroke();
    }
    for (let y = (-cam.y + h / 2) % 50; y < h; y += 50) {
      ctx.beginPath();
      ctx.moveTo(0, y * cam.scale - 0.5);
      ctx.lineTo(this.width, y * cam.scale - 0.5);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawBorder(ctx) {
    const { minX, minY, maxX, maxY } = this.world.border;
    ctx.save();
    ctx.strokeStyle = this.settings.darkTheme ? '#444444' : '#CCCCCC';
    ctx.lineWidth = 20;
    ctx.strokeRect(minX, minY, maxX - minX, maxY - minY);
    ctx.restore();
  }

  drawCell(ctx, cell, now, alpha) {
    const cam = this.world.camera;
    const halfW = this.width / 2 / cam.scale;
    const halfH = this.height / 2 / cam.scale;
    if (
      cell.x + cell.size + 40 < cam.x - halfW ||
      cell.y + cell.size + 40 < cam.y - halfH ||
      cell.x - cell.size - 40 > cam.x + halfW ||
      cell.y - cell.size - 40 > cam.y + halfH
    ) {
      return;
    }

    cell.drawCount++;
    cell.updatePos(now);

    ctx.save();
    ctx.globalAlpha = alpha;
    const skinInfo = this.getSkinRenderInfo(cell);
    const skinImg = skinInfo?.image || null;
    const baseColor = skinInfo?.color || cell.color;
    const fillColor = this.settings.noColors ? '#FFFFFF' : baseColor;
    const strokeColor = this.settings.noColors ? '#AAAAAA' : baseColor;
    ctx.fillStyle = fillColor;
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.lineJoin = cell.isVirus ? 'miter' : 'round';

    if (cell.isVirus) {
      const spikes = 30;
      ctx.beginPath();
      for (let i = 0; i < spikes; i++) {
        const angle = (i / spikes) * Math.PI * 2;
        const r = cell.size + (i % 2 === 0 ? 5 : 0);
        const px = cell.x + Math.cos(angle) * r;
        const py = cell.y + Math.sin(angle) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else {
      ctx.beginPath();
      ctx.arc(cell.x, cell.y, cell.size, 0, Math.PI * 2, false);
      ctx.closePath();
    }

    ctx.fill();

    if (skinImg) {
      ctx.save();
      ctx.clip();
      ctx.drawImage(
        skinImg,
        cell.x - cell.size - 2,
        cell.y - cell.size - 2,
        cell.size * 2 + 4,
        cell.size * 2 + 4,
      );
      ctx.restore();
    }

    if (!cell.isFood && cell.size > 20) {
      ctx.strokeStyle = '#000000';
      ctx.globalAlpha = alpha * 0.15;
      ctx.stroke();
    }
    ctx.globalAlpha = alpha;

    const isOwned = this.world.ownedIds.has(cell.id);
    let textY = Math.floor(cell.y);
    if ((this.settings.namesEnabled || isOwned) && cell.name && !cell.isFood && !cell.isEjected) {
      const fontSize = Math.max(Math.floor(0.3 * cell.size), 24);
      if (!cell._nameCache) {
        cell._nameCache = new CachedText(fontSize, '#FFFFFF', true, '#000000');
      }
      cell._nameCache.setSize(fontSize);
      cell._nameCache.setValue(cell.name);
      const scale = Math.max(0.5, Math.ceil(10 * cam.scale) / 10);
      cell._nameCache.setScale(scale);
      const img = cell._nameCache.render();
      const w = img.width / scale;
      const h = img.height / scale;
      ctx.drawImage(img, Math.floor(cell.x - w / 2), Math.floor(textY - h / 2), w, h);
      textY += h / 2 + 4;
    }

    if (
      this.settings.showMass &&
      !cell.isFood &&
      !cell.isEjected &&
      (isOwned || (this.world.ownedIds.size === 0 && !cell.isVirus && cell.size > 20))
    ) {
      const mass = Math.floor((cell.size * cell.size) / 100);
      const fontSize = Math.max(Math.floor(0.15 * cell.size), 14);
      if (!cell._massCache) {
        cell._massCache = new CachedText(fontSize, '#FFFFFF', true, '#000000');
      }
      cell._massCache.setSize(fontSize);
      cell._massCache.setValue(mass);
      const scale = Math.max(0.5, Math.ceil(10 * cam.scale) / 10);
      cell._massCache.setScale(scale);
      const img = cell._massCache.render();
      const w = img.width / scale;
      const h = img.height / scale;
      ctx.drawImage(img, Math.floor(cell.x - w / 2), Math.floor(textY - h / 2), w, h);
    }

    ctx.restore();
  }

  drawStatsGraph(canvas) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const history = this.world.stats.massHistory;
    if (history.length < 2) return;

    let maxVal = 200;
    for (const val of history) {
      if (val > maxVal) maxVal = val;
    }

    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = this.world.stats.color;
    ctx.fillStyle = this.world.stats.color;
    ctx.beginPath();
    ctx.moveTo(0, h - (history[0] / maxVal) * (h - 10));
    for (let i = 1; i < history.length; i++) {
      const px = (i / (history.length - 1)) * w;
      const py = h - (history[i] / maxVal) * (h - 10);
      ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.globalAlpha = 0.4;
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}
