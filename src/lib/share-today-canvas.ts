import {
  buildShareTodayCardModel,
  type ShareTodayCardInput,
  type ShareTodayCardModel,
} from '@/domain/share-today-card';

export const SHARE_CARD_WIDTH = 1200;
export const SHARE_CARD_HEIGHT = 630;
const RANK_ICON_TIMEOUT_MS = 2000;

const SANS_FONT = 'Inter, "Segoe UI", system-ui, -apple-system, sans-serif';
const MONO_FONT = '"JetBrains Mono", "Cascadia Code", ui-monospace, SFMono-Regular, Menlo, monospace';

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  fillStyle: string | CanvasGradient,
  strokeStyle?: string,
  lineWidth = 1,
) {
  traceRoundedRect(ctx, x, y, width, height, radius);
  ctx.fillStyle = fillStyle;
  ctx.fill();
  if (strokeStyle) {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = '…';
  let end = text.length;
  while (end > 0 && ctx.measureText(`${text.slice(0, end)}${ellipsis}`).width > maxWidth) {
    end -= 1;
  }
  return end > 0 ? `${text.slice(0, end)}${ellipsis}` : ellipsis;
}

function loadCorsImage(url: string, timeoutMs = RANK_ICON_TIMEOUT_MS): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return Promise.resolve(null);

  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;

    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(result);
    };

    const timer = setTimeout(() => finish(null), timeoutMs);
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        finish(img);
      } else {
        finish(null);
      }
    };
    img.onerror = () => finish(null);
    img.src = url;
  });
}

function drawFallbackRankEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  accentHex: string,
) {
  const half = size / 2;
  ctx.save();

  // Outer tactical diamond
  ctx.beginPath();
  ctx.moveTo(cx, cy - half);
  ctx.lineTo(cx + half * 0.88, cy);
  ctx.lineTo(cx, cy + half);
  ctx.lineTo(cx - half * 0.88, cy);
  ctx.closePath();
  ctx.fillStyle = 'rgba(15, 20, 29, 0.95)';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = accentHex;
  ctx.stroke();

  // Inner geometric core
  const inner = half * 0.48;
  ctx.beginPath();
  ctx.moveTo(cx, cy - inner);
  ctx.lineTo(cx + inner * 0.85, cy);
  ctx.lineTo(cx, cy + inner);
  ctx.lineTo(cx - inner * 0.85, cy);
  ctx.closePath();
  ctx.fillStyle = accentHex;
  ctx.globalAlpha = 0.85;
  ctx.fill();

  ctx.restore();
}

function drawRankIconOrFallback(
  ctx: CanvasRenderingContext2D,
  rankIcon: HTMLImageElement | null,
  x: number,
  y: number,
  size: number,
  accentHex: string,
) {
  if (rankIcon) {
    try {
      ctx.drawImage(rankIcon, x, y, size, size);
      return;
    } catch {
      // Fallback below
    }
  }
  drawFallbackRankEmblem(ctx, x + size / 2, y + size / 2, size * 0.86, accentHex);
}

function drawBackground(ctx: CanvasRenderingContext2D, model: ShareTodayCardModel) {
  ctx.fillStyle = '#0B0F17';
  ctx.fillRect(0, 0, SHARE_CARD_WIDTH, SHARE_CARD_HEIGHT);

  // Subtle accent glow in upper-right corner
  const glow = ctx.createRadialGradient(
    SHARE_CARD_WIDTH - 140,
    90,
    10,
    SHARE_CARD_WIDTH - 140,
    90,
    460,
  );
  glow.addColorStop(0, model.accent.softBgHex);
  glow.addColorStop(1, 'rgba(11, 15, 23, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, SHARE_CARD_WIDTH, SHARE_CARD_HEIGHT);

  // Subtle tactical red glow in bottom-left
  const secondaryGlow = ctx.createRadialGradient(140, SHARE_CARD_HEIGHT - 80, 10, 140, SHARE_CARD_HEIGHT - 80, 340);
  secondaryGlow.addColorStop(0, 'rgba(255, 70, 85, 0.08)');
  secondaryGlow.addColorStop(1, 'rgba(11, 15, 23, 0)');
  ctx.fillStyle = secondaryGlow;
  ctx.fillRect(0, 0, SHARE_CARD_WIDTH, SHARE_CARD_HEIGHT);

  // Main surface frame
  fillRoundedRect(
    ctx,
    36,
    32,
    SHARE_CARD_WIDTH - 72,
    SHARE_CARD_HEIGHT - 64,
    22,
    '#121824',
    'rgba(255, 255, 255, 0.09)',
    1.5,
  );

  // Top tactical accent line
  fillRoundedRect(ctx, 36, 32, SHARE_CARD_WIDTH - 72, 4, 2, model.accent.hex);
}

function drawHeader(ctx: CanvasRenderingContext2D, model: ShareTodayCardModel) {
  const left = 72;
  const right = SHARE_CARD_WIDTH - 72;
  const topY = 74;

  // Crimson dot
  ctx.beginPath();
  ctx.arc(left + 6, topY - 4, 6, 0, Math.PI * 2);
  ctx.fillStyle = '#FF4655';
  ctx.fill();

  // Brand title
  ctx.font = `700 16px ${SANS_FONT}`;
  ctx.fillStyle = '#E2E8F0';
  ctx.textBaseline = 'middle';
  ctx.fillText(model.headerTitle.toUpperCase(), left + 22, topY - 4);

  // Matches pill on right
  ctx.font = `600 14px ${MONO_FONT}`;
  const pillText = model.matchesLabel;
  const pillWidth = ctx.measureText(pillText).width + 26;
  const pillX = right - pillWidth;
  fillRoundedRect(ctx, pillX, topY - 19, pillWidth, 30, 8, 'rgba(255, 255, 255, 0.06)', 'rgba(255, 255, 255, 0.12)');
  ctx.fillStyle = '#E2E8F0';
  ctx.fillText(pillText, pillX + 13, topY - 4);

  // Date & timezone to the left of matches pill
  ctx.font = `500 14px ${MONO_FONT}`;
  ctx.fillStyle = '#94A3B8';
  const dateMetaWidth = ctx.measureText(model.dateMetaLabel).width;
  ctx.fillText(model.dateMetaLabel, pillX - dateMetaWidth - 18, topY - 4);

  // Divider
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left, 106);
  ctx.lineTo(right, 106);
  ctx.stroke();
}

function drawPlayerAndRankRow(
  ctx: CanvasRenderingContext2D,
  model: ShareTodayCardModel,
  rankIcon: HTMLImageElement | null,
) {
  const left = 72;
  const right = SHARE_CARD_WIDTH - 72;
  const rowY = 128;

  // Rank pill on the right
  const rankBoxWidth = 310;
  const rankBoxHeight = 76;
  const rankBoxX = right - rankBoxWidth;

  fillRoundedRect(
    ctx,
    rankBoxX,
    rowY,
    rankBoxWidth,
    rankBoxHeight,
    14,
    '#0F141D',
    'rgba(255, 255, 255, 0.09)',
  );

  drawRankIconOrFallback(ctx, rankIcon, rankBoxX + 14, rowY + 11, 54, model.tierAccentHex);

  ctx.textBaseline = 'alphabetic';
  ctx.font = `600 12px ${SANS_FONT}`;
  ctx.fillStyle = '#94A3B8';
  ctx.fillText('ELO ATUAL', rankBoxX + 82, rowY + 28);

  ctx.font = `800 22px ${SANS_FONT}`;
  ctx.fillStyle = '#FFFFFF';
  const rankTitle = truncateText(ctx, model.rankName, rankBoxWidth - 102);
  ctx.fillText(rankTitle, rankBoxX + 82, rowY + 52);

  ctx.font = `700 14px ${MONO_FONT}`;
  ctx.fillStyle = model.tierAccentHex;
  const rrLine = model.eloRangeLabel ? `${model.rankRrLabel} · ${model.eloRangeLabel}` : model.rankRrLabel;
  ctx.fillText(truncateText(ctx, rrLine, rankBoxWidth - 102), rankBoxX + 82, rowY + 70);

  // Player name & region on the left
  const maxNameWidth = rankBoxX - left - 28;
  ctx.font = `800 34px ${SANS_FONT}`;
  ctx.fillStyle = '#FFFFFF';
  const playerText = truncateText(ctx, model.playerName, maxNameWidth);
  ctx.fillText(playerText, left, rowY + 38);

  // Region badge below name
  ctx.font = `700 13px ${MONO_FONT}`;
  const regionW = ctx.measureText(model.regionLabel).width + 20;
  fillRoundedRect(ctx, left, rowY + 50, regionW, 24, 6, 'rgba(255, 70, 85, 0.14)', 'rgba(255, 70, 85, 0.35)');
  ctx.fillStyle = '#FF8A94';
  ctx.textBaseline = 'middle';
  ctx.fillText(model.regionLabel, left + 10, rowY + 62);

  if (model.streakLabel) {
    const streakBg =
      model.streakType === 'win' ? 'rgba(16, 185, 129, 0.14)' : 'rgba(255, 70, 85, 0.14)';
    const streakBorder =
      model.streakType === 'win' ? 'rgba(16, 185, 129, 0.35)' : 'rgba(255, 70, 85, 0.35)';
    const streakColor = model.streakType === 'win' ? '#6EE7B7' : '#FF8A94';

    ctx.font = `600 13px ${SANS_FONT}`;
    const streakW = ctx.measureText(model.streakLabel).width + 22;
    fillRoundedRect(ctx, left + regionW + 10, rowY + 50, streakW, 24, 6, streakBg, streakBorder);
    ctx.fillStyle = streakColor;
    ctx.fillText(model.streakLabel, left + regionW + 21, rowY + 62);
  }
}

function drawActiveDayBody(ctx: CanvasRenderingContext2D, model: ShareTodayCardModel) {
  const left = 72;
  const right = SHARE_CARD_WIDTH - 72;
  const contentWidth = right - left;
  const mainY = 232;
  const mainH = 200;

  // Left: RR Net Hero
  const heroW = 445;
  fillRoundedRect(
    ctx,
    left,
    mainY,
    heroW,
    mainH,
    16,
    '#0F141D',
    model.accent.borderHex,
    1.5,
  );

  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 13px ${SANS_FONT}`;
  ctx.fillStyle = '#94A3B8';
  ctx.fillText('SALDO LÍQUIDO DE RR HOJE', left + 28, mainY + 40);

  ctx.font = `900 72px ${MONO_FONT}`;
  ctx.fillStyle = model.accent.hex;
  ctx.fillText(model.rrNetLabel, left + 26, mainY + 124);

  // Record line (W - L · Winrate)
  ctx.font = `700 20px ${MONO_FONT}`;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(model.recordLabel, left + 28, mainY + 168);

  const recordW = ctx.measureText(model.recordLabel).width;
  ctx.font = `500 16px ${SANS_FONT}`;
  ctx.fillStyle = '#94A3B8';
  const winRateItem = model.kpis[0];
  ctx.fillText(`·  Winrate ${winRateItem?.value ?? '—'}`, left + 28 + recordW + 12, mainY + 168);

  // Right: Gain vs Loss Breakdown
  const breakdownX = left + heroW + 22;
  const breakdownW = contentWidth - heroW - 22;
  fillRoundedRect(
    ctx,
    breakdownX,
    mainY,
    breakdownW,
    mainH,
    16,
    '#0F141D',
    'rgba(255, 255, 255, 0.08)',
  );

  const subPad = 22;
  const subGap = 16;
  const subW = (breakdownW - subPad * 2 - subGap) / 2;
  const subY = mainY + 22;
  const subH = 98;

  // RR Gained subcard
  fillRoundedRect(
    ctx,
    breakdownX + subPad,
    subY,
    subW,
    subH,
    12,
    'rgba(16, 185, 129, 0.08)',
    'rgba(16, 185, 129, 0.25)',
  );
  ctx.font = `700 12px ${SANS_FONT}`;
  ctx.fillStyle = '#6EE7B7';
  ctx.fillText('RR GANHO HOJE', breakdownX + subPad + 18, subY + 32);
  ctx.font = `800 34px ${MONO_FONT}`;
  ctx.fillStyle = '#34D399';
  ctx.fillText(model.rrGainedLabel, breakdownX + subPad + 18, subY + 76);

  // RR Lost subcard
  const lostX = breakdownX + subPad + subW + subGap;
  fillRoundedRect(
    ctx,
    lostX,
    subY,
    subW,
    subH,
    12,
    'rgba(255, 70, 85, 0.08)',
    'rgba(255, 70, 85, 0.28)',
  );
  ctx.font = `700 12px ${SANS_FONT}`;
  ctx.fillStyle = '#FF8A94';
  ctx.fillText('RR PERDIDO HOJE', lostX + 18, subY + 32);
  ctx.font = `800 34px ${MONO_FONT}`;
  ctx.fillStyle = '#FF4655';
  ctx.fillText(model.rrLostLabel, lostX + 18, subY + 76);

  // Proportional bar
  const barX = breakdownX + subPad;
  const barY = mainY + 142;
  const barW = breakdownW - subPad * 2;
  const barH = 14;
  fillRoundedRect(ctx, barX, barY, barW, barH, 7, 'rgba(255, 255, 255, 0.07)');

  const gainedW = Math.round((barW * model.gainedShare) / 100);
  const lostW = barW - gainedW;

  ctx.save();
  traceRoundedRect(ctx, barX, barY, barW, barH, 7);
  ctx.clip();
  if (gainedW > 0) {
    ctx.fillStyle = '#10B981';
    ctx.fillRect(barX, barY, gainedW, barH);
  }
  if (lostW > 0) {
    ctx.fillStyle = '#FF4655';
    ctx.fillRect(barX + gainedW, barY, lostW, barH);
  }
  ctx.restore();

  ctx.font = `600 13px ${MONO_FONT}`;
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(`Ganho ${model.gainedShare}%`, barX, barY + 34);
  const lostLabel = `Perda ${model.lostShare}%`;
  const lostLabelW = ctx.measureText(lostLabel).width;
  ctx.fillText(lostLabel, barX + barW - lostLabelW, barY + 34);

  // Bottom 5 KPI tiles
  const kpiY = 454;
  const kpiH = 112;
  const kpiGap = 16;
  const kpiCount = model.kpis.length;
  const kpiW = (contentWidth - kpiGap * (kpiCount - 1)) / kpiCount;

  model.kpis.forEach((kpi, index) => {
    const x = left + index * (kpiW + kpiGap);
    fillRoundedRect(ctx, x, kpiY, kpiW, kpiH, 14, '#161C28', 'rgba(255, 255, 255, 0.08)');

    ctx.font = `700 12px ${SANS_FONT}`;
    ctx.fillStyle = '#94A3B8';
    ctx.fillText(kpi.label.toUpperCase(), x + 20, kpiY + 34);

    ctx.font = `800 32px ${MONO_FONT}`;
    ctx.fillStyle =
      kpi.id === 'winRate' && model.accent.tone !== 'neutral' ? model.accent.hex : '#FFFFFF';
    ctx.fillText(kpi.value, x + 20, kpiY + 84);
  });
}

function drawEmptyDayBody(
  ctx: CanvasRenderingContext2D,
  model: ShareTodayCardModel,
  rankIcon: HTMLImageElement | null,
) {
  const left = 72;
  const right = SHARE_CARD_WIDTH - 72;
  const boxW = right - left;
  const boxY = 238;
  const boxH = 318;

  ctx.save();
  traceRoundedRect(ctx, left, boxY, boxW, boxH, 18);
  ctx.fillStyle = '#0F141D';
  ctx.fill();
  ctx.setLineDash([8, 6]);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  const centerX = SHARE_CARD_WIDTH / 2;
  drawRankIconOrFallback(ctx, rankIcon, centerX - 44, boxY + 42, 88, model.tierAccentHex);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `800 28px ${SANS_FONT}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(model.emptyStateTitle, centerX, boxY + 178);

  ctx.font = `700 20px ${MONO_FONT}`;
  ctx.fillStyle = model.tierAccentHex;
  ctx.fillText(model.rankLabel, centerX, boxY + 218);

  ctx.font = `500 16px ${SANS_FONT}`;
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(
    truncateText(ctx, `Fuso ${model.timezone} · Nenhum saldo de RR registrado hoje.`, boxW - 80),
    centerX,
    boxY + 260,
  );
  ctx.textAlign = 'left';
}

export async function renderTodayShareCardPng(input: ShareTodayCardInput): Promise<Blob> {
  if (typeof document === 'undefined') {
    throw new Error('Canvas 2D só pode ser renderizado no navegador.');
  }

  const model = buildShareTodayCardModel(input);
  const canvas = document.createElement('canvas');
  canvas.width = SHARE_CARD_WIDTH;
  canvas.height = SHARE_CARD_HEIGHT;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Não foi possível inicializar o contexto Canvas 2D.');
  }

  const rankIcon = model.rankIconUrl ? await loadCorsImage(model.rankIconUrl) : null;

  drawBackground(ctx, model);
  drawHeader(ctx, model);
  drawPlayerAndRankRow(ctx, model, rankIcon);

  if (model.isEmptyDay) {
    drawEmptyDayBody(ctx, model, rankIcon);
  } else {
    drawActiveDayBody(ctx, model);
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Falha ao exportar o card em PNG.'));
          return;
        }
        resolve(blob);
      },
      'image/png',
    );
  });
}
