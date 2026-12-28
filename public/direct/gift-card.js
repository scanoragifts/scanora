import "@fontsource/great-vibes/400.css";
import blossomsUrl from "./assets/wish-blossoms.svg?url";

function roundRect(context, x, y, width, height, radius) {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
}

function linesFor(context, text, maxWidth) {
  const lines = [];
  let line = "";
  for (const word of text.trim().split(/\s+/u)) {
    const candidate = line ? `${line} ${word}` : word;
    if (context.measureText(candidate).width <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const character of Array.from(word)) {
      if (line && context.measureText(line + character).width > maxWidth) {
        lines.push(line);
        line = "";
      }
      line += character;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawWish(context, wish) {
  let lines;
  for (let size = 144; size >= 48; size -= 2) {
    context.font = `600 ${size}px "Cormorant Garamond", Georgia, serif`;
    lines = linesFor(context, wish, 1160);
    const lineHeight = size * 1.12;
    if (lines.length * lineHeight <= 420) {
      lines.forEach((line, index) => context.fillText(line, 800, 620 + (index - (lines.length - 1) / 2) * lineHeight));
      return;
    }
  }
  const visible = lines.slice(0, 6);
  while (context.measureText(`${visible[5]}…`).width > 1160) visible[5] = Array.from(visible[5]).slice(0, -1).join("");
  visible[5] += "…";
  visible.forEach((line, index) => context.fillText(line, 800, 620 + (index - 2.5) * 54));
}

function heart(context, x, y, size) {
  context.save();
  context.translate(x, y);
  context.scale(size / 32, size / 32);
  context.beginPath();
  context.moveTo(0, 12);
  context.bezierCurveTo(-31, -8, -9, -29, 0, -12);
  context.bezierCurveTo(9, -29, 31, -8, 0, 12);
  context.closePath();
  context.fill();
  context.restore();
}

function drawQr(context, qr, left, top, moduleSize) {
  const size = qr.modules.size;
  const ink = "#612b40";
  const finder = (row, column) => (row < 7 && (column < 7 || column >= size - 7)) ||
    (row >= size - 7 && column < 7);
  context.fillStyle = ink;
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      if (!qr.modules.get(row, column) || finder(row, column)) continue;
      const x = left + (column + 4) * moduleSize;
      const y = top + (row + 4) * moduleSize;
      if (qr.modules.isReserved(row, column)) {
        context.fillRect(x, y, moduleSize, moduleSize);
      } else {
        roundRect(context, x, y, moduleSize, moduleSize, moduleSize * 0.28);
        context.fill();
      }
    }
  }
  for (const [row, column] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
    const x = left + (column + 4) * moduleSize;
    const y = top + (row + 4) * moduleSize;
    context.fillStyle = ink;
    roundRect(context, x, y, moduleSize * 7, moduleSize * 7, moduleSize * 1.5);
    context.fill();
    context.fillStyle = "#fffdfb";
    roundRect(context, x + moduleSize, y + moduleSize, moduleSize * 5, moduleSize * 5, moduleSize);
    context.fill();
    context.fillStyle = ink;
    roundRect(context, x + moduleSize * 2, y + moduleSize * 2, moduleSize * 3, moduleSize * 3, moduleSize * 0.7);
    context.fill();
  }
}

function qrFor(url, qrCode) {
  try {
    return qrCode.create(url, { errorCorrectionLevel: "M" });
  } catch (error) {
    try {
      return qrCode.create(url, { errorCorrectionLevel: "L" });
    } catch (fallbackError) {
      console.error("Could not encode the gift link as a QR code:", error, fallbackError);
      throw new Error("This gift is too long to fit in a scannable card.");
    }
  }
}

export async function makeGiftCard(url, gift, qrCode) {
  const qr = qrFor(url, qrCode);
  if (gift.template === "wedding") {
    const moduleSize = Math.floor(2400 / (qr.modules.size + 8));
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = moduleSize * (qr.modules.size + 8);
    const context = canvas.getContext("2d");
    if (!context) throw new Error(`This browser could not create the ${gift.invitation === 1 ? "invitation" : "wedding"} QR code.`);
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#000";
    for (let row = 0; row < qr.modules.size; row++) {
      for (let column = 0; column < qr.modules.size; column++) {
        if (qr.modules.get(row, column)) {
          context.fillRect((column + 4) * moduleSize, (row + 4) * moduleSize, moduleSize, moduleSize);
        }
      }
    }
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error(`This browser could not save the ${gift.invitation === 1 ? "invitation" : "wedding"} QR code.`);
    return { canvas, blob };
  }
  const dense = qr.modules.size > 105;
  const height = dense ? 2700 : 2300;
  const blossoms = new Image();
  blossoms.src = blossomsUrl;
  await Promise.all([
    document.fonts.load('600 144px "Cormorant Garamond"', gift.wish),
    document.fonts.load('400 154px "Great Vibes"'),
    blossoms.decode()
  ]);
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser could not create the gift image.");

  const background = context.createLinearGradient(0, 0, 1600, height);
  background.addColorStop(0, "#733e50");
  background.addColorStop(0.5, "#a26a78");
  background.addColorStop(1, "#663445");
  context.fillStyle = background;
  context.fillRect(0, 0, 1600, height);
  context.save();
  context.shadowColor = "#3e162b55";
  context.shadowBlur = 60;
  context.shadowOffsetY = 18;
  context.fillStyle = "#fffaf4";
  roundRect(context, 64, 64, 1472, height - 128, [620, 620, 24, 24]);
  context.fill();
  context.restore();
  context.strokeStyle = "#c29a72";
  context.lineWidth = 3;
  roundRect(context, 94, 94, 1412, height - 188, [594, 594, 10, 10]);
  context.stroke();
  context.strokeStyle = "#e2c8b0";
  context.lineWidth = 1.5;
  roundRect(context, 108, 108, 1384, height - 216, [580, 580, 8, 8]);
  context.stroke();
  context.save();
  context.globalAlpha = 0.8;
  context.drawImage(blossoms, 0, 5, 550, 550);
  context.translate(1600, height);
  context.rotate(Math.PI);
  context.drawImage(blossoms, 0, 5, 500, 500);
  context.restore();

  const glow = context.createRadialGradient(800, 650, 50, 800, 650, 650);
  glow.addColorStop(0, "#f3d9d64d");
  glow.addColorStop(1, "#fffaf400");
  context.fillStyle = glow;
  context.fillRect(160, 200, 1280, 850);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = "#a57964";
  context.font = '600 28px "Cormorant Garamond", Georgia, serif';
  context.letterSpacing = "7px";
  context.fillText(gift.template === "love" ? "A STORY WORTH CELEBRATING" : "A MOMENT MADE FOR YOU", 800, 205);
  context.letterSpacing = "0px";
  context.fillStyle = "#9c5267";
  context.font = '400 154px "Great Vibes", cursive';
  context.fillText(gift.template === "love" ? (gift.bond === 1 ? "A bond to cherish" : "A love like ours") : "For you, with love", 800, 320);
  context.fillStyle = "#612b40";
  drawWish(context, gift.wish || "A little surprise for you");
  context.strokeStyle = "#c29a72";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(570, 920);
  context.lineTo(740, 920);
  context.moveTo(860, 920);
  context.lineTo(1030, 920);
  context.stroke();
  context.fillStyle = "#a85d72";
  heart(context, 800, 920, 48);

  const quiet = 4;
  const maxSize = dense ? 1340 : 840;
  const moduleSize = Math.floor(maxSize / (qr.modules.size + quiet * 2));
  const qrSize = moduleSize * (qr.modules.size + quiet * 2);
  const left = Math.round((1600 - qrSize) / 2);
  const top = 1040;
  context.save();
  context.shadowColor = "#6b303c1a";
  context.shadowBlur = 55;
  context.shadowOffsetY = 22;
  context.fillStyle = "#fffdfb";
  roundRect(context, left - 28, top - 28, qrSize + 56, qrSize + 56, 32);
  context.fill();
  context.restore();
  context.strokeStyle = "#d4b28b";
  context.lineWidth = 2;
  roundRect(context, left - 28, top - 28, qrSize + 56, qrSize + 56, 32);
  context.stroke();
  context.fillStyle = "#fffdfb";
  context.fillRect(left, top, qrSize, qrSize);
  drawQr(context, qr, left, top, moduleSize);
  context.fillStyle = "#773b50";
  context.font = '400 112px "Great Vibes", cursive';
  context.fillText(gift.template === "love" ? "Our story continues" : "A little closer to my heart",
    800, top + qrSize + 150);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("This browser could not save the gift image.");
  return { canvas, blob };
}
