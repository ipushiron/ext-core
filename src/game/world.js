export class Cell {
  constructor(id, x, y, size, color, name = '') {
    this.id = id;
    this.x = x;
    this.y = y;
    this.size = size;
    this.ox = x;
    this.oy = y;
    this.oSize = size;
    this.nx = x;
    this.ny = y;
    this.nSize = size;
    this.color = color || '#888888';
    this.name = name || '';
    this.skin = null;
    this.isVirus = false;
    this.isAgitated = false;
    this.isEjected = false;
    this.isFood = false;
    this.isFriend = false;
    this.accountId = null;
    this.destroyed = false;
    this.updateTime = Date.now();
    this.drawCount = 0;
    this.points = [];
    this.wasSimpleDraw = true;
  }

  updatePos(now) {
    let t = (now - this.updateTime) / 120;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    this.x = this.ox + (this.nx - this.ox) * t;
    this.y = this.oy + (this.ny - this.oy) * t;
    this.size = this.oSize + (this.nSize - this.oSize) * t;
    if (Math.abs(this.size - this.nSize) < 0.01) this.size = this.nSize;
    return t;
  }

  moveTo(x, y, size, now) {
    this.updatePos(now);
    this.ox = this.x;
    this.oy = this.y;
    this.oSize = this.size;
    this.nx = x;
    this.ny = y;
    this.nSize = size;
    this.updateTime = now;
  }
}

export class WorldState {
  constructor() {
    this.reset();
  }

  reset() {
    this.cellsById = new Map();
    this.cells = [];
    this.dyingCells = [];
    this.ownedIds = new Set();
    this.border = { minX: 0, minY: 0, maxX: 14142, maxY: 14142 };
    this.camera = {
      x: 7071,
      y: 7071,
      scale: 1,
      targetX: 7071,
      targetY: 7071,
      targetScale: 1,
      zoom: 1,
    };
    this.leaderboard = [];
    this.teamScores = null;
    this.ghostCells = [];
    this.playersAmount = 0;
    this.isPlaying = false;
    this.isSpectating = false;
    this.maxScore = 0;
    this.stats = {
      foodEaten: 0,
      cellsEaten: 0,
      highestMass: 0,
      topPosition: 0,
      leaderboardTime: 0,
      startTime: 0,
      endTime: 0,
      massHistory: [],
      color: '#5bc0de',
    };
  }

  clearEntities() {
    this.cellsById.clear();
    this.cells = [];
    this.dyingCells = [];
    this.ownedIds.clear();
    this.ghostCells = [];
  }

  get ownedCells() {
    const list = [];
    for (const id of this.ownedIds) {
      const cell = this.cellsById.get(id);
      if (cell) list.push(cell);
    }
    return list;
  }

  get totalScore() {
    let score = 0;
    for (const cell of this.ownedCells) {
      score += cell.nSize * cell.nSize;
    }
    return score;
  }

  setBorder({ minX, minY, maxX, maxY }) {
    this.border = { minX, minY, maxX, maxY };
    if (!this.isPlaying && !this.isSpectating) {
      this.camera.x = this.camera.targetX = (minX + maxX) / 2;
      this.camera.y = this.camera.targetY = (minY + maxY) / 2;
    }
  }

  claimCell(id) {
    this.ownedIds.add(id);
  }

  applyViewportUpdate({ eats, cells, removals }, now = Date.now()) {
    const hadOwned = this.ownedCells.length > 0;

    for (const { killerId, victimId } of eats) {
      const killer = this.cellsById.get(killerId);
      const victim = this.cellsById.get(victimId);
      if (killer && victim) {
        if (this.ownedIds.has(killerId)) {
          if (victim.size < 30 || victim.isFood) {
            this.stats.foodEaten++;
          } else if (!this.ownedIds.has(victimId) && !victim.isEjected) {
            this.stats.cellsEaten++;
          }
        }
        victim.moveTo(killer.x, killer.y, victim.size, now);
        this.removeCell(victimId, true);
      }
    }

    let spawnedNow = false;
    for (const record of cells) {
      let cell = this.cellsById.get(record.id);
      if (cell) {
        cell.moveTo(record.x, record.y, record.size, now);
        if (record.color) cell.color = record.color;
      } else {
        cell = new Cell(
          record.id,
          record.x,
          record.y,
          record.size,
          record.color || '#888888',
          record.name || '',
        );
        cell.updateTime = now;
        this.cellsById.set(record.id, cell);
        this.cells.push(cell);
      }
      cell.isVirus = record.isVirus;
      cell.isAgitated = record.isAgitated;
      cell.isEjected = record.isEjected;
      cell.isFood = record.isFood;
      cell.isFriend = record.isFriend;
      if (record.skin) cell.skin = record.skin;
      if (record.name) cell.name = record.name;
      if (record.accountId !== null) cell.accountId = record.accountId;

      if (this.ownedIds.has(record.id) && !this.isPlaying) {
        this.isPlaying = true;
        this.isSpectating = false;
        this.camera.x = this.camera.targetX = cell.x;
        this.camera.y = this.camera.targetY = cell.y;
        this.maxScore = 0;
        this.stats = {
          foodEaten: 0,
          cellsEaten: 0,
          highestMass: 0,
          topPosition: 0,
          leaderboardTime: 0,
          startTime: now,
          endTime: 0,
          massHistory: [],
          color: cell.color,
        };
        spawnedNow = true;
      }
    }

    for (const id of removals) {
      this.removeCell(id, false);
    }

    const diedNow = hadOwned && this.ownedCells.length === 0;
    if (diedNow) {
      this.isPlaying = false;
      this.stats.endTime = now;
      this.stats.highestMass = Math.floor(this.maxScore / 100);
    }

    return { spawnedNow, diedNow };
  }

  removeCell(id, animate) {
    const cell = this.cellsById.get(id);
    if (!cell) return;
    this.cellsById.delete(id);
    const idx = this.cells.indexOf(cell);
    if (idx !== -1) this.cells.splice(idx, 1);
    this.ownedIds.delete(id);
    cell.destroyed = true;
    if (animate && cell.drawCount > 0) {
      this.dyingCells.push(cell);
    }
  }
}
