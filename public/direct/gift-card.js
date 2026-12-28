import "@fontsource/great-vibes/400.css";
import blossomsUrl from "./assets/card-watercolor.svg?url";

const cardPaper = "#faf6f0";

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
  for (let size = 208; size >= 28; size -= 4) {
    context.font = `400 ${size}px "Great Vibes", Georgia, cursive`;
    const lines = linesFor(context, wish, 1040);
    const lineHeight = size * 1.2;
    if (lines.length * lineHeight <= 420) {
      lines.forEach((line, index) => context.fillText(line, 800, 690 + (index - (lines.length - 1) / 2) * lineHeight));
      return;
    }
  }
  throw new Error("This greeting is too long to fit on the card. Please shorten it.");
}

function drawPaperGrain(context, width, height) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 128;
  const grain = tile.getContext("2d");
  if (!grain) throw new Error("This browser could not create the card texture.");
  const pixels = grain.createImageData(tile.width, tile.height);
  let seed = 193;
  for (let index = 0; index < pixels.data.length; index += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const shade = seed >>> 24;
    pixels.data[index] = pixels.data[index + 1] = pixels.data[index + 2] = shade;
    pixels.data[index + 3] = 255;
  }
  grain.putImageData(pixels, 0, 0);
  const pattern = context.createPattern(tile, "repeat");
  if (!pattern) throw new Error("This browser could not create the card texture.");
  context.save();
  context.globalAlpha = 0.04;
  context.fillStyle = pattern;
  context.fillRect(0, 0, width, height);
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
    context.fillStyle = cardPaper;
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
    document.fonts.load('600 48px "Cormorant Garamond"'),
    document.fonts.load('400 208px "Great Vibes"', `For you, with love ${gift.wish || ""}`),
    blossoms.decode()
  ]);
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser could not create the gift image.");

  const background = context.createLinearGradient(0, 0, 1600, height);
  background.addColorStop(0, "#6b3a46");
  background.addColorStop(0.5, "#895662");
  background.addColorStop(1, "#63333f");
  context.fillStyle = background;
  context.fillRect(0, 0, 1600, height);
  context.save();
  context.shadowColor = "#3e162b55";
  context.shadowBlur = 60;
  context.shadowOffsetY = 18;
  context.fillStyle = cardPaper;
  roundRect(context, 64, 64, 1472, height - 128, [620, 620, 24, 24]);
  context.fill();
  context.restore();
  drawPaperGrain(context, canvas.width, canvas.height);
  context.save();
  roundRect(context, 64, 64, 1472, height - 128, [620, 620, 24, 24]);
  context.clip();
  context.shadowColor = "rgba(0, 0, 0, 0.12)";
  context.shadowBlur = 32;
  context.shadowOffsetY = 8;
  context.strokeStyle = "rgba(0, 0, 0, 0.04)";
  context.lineWidth = 6;
  roundRect(context, 64, 64, 1472, height - 128, [620, 620, 24, 24]);
  context.stroke();
  context.restore();
  context.strokeStyle = "#c5a059";
  context.lineWidth = 3;
  roundRect(context, 94, 94, 1412, height - 188, [594, 594, 10, 10]);
  context.stroke();
  context.save();
  context.shadowColor = "rgba(91, 56, 55, 0.16)";
  context.shadowBlur = 16;
  context.shadowOffsetY = 8;
  context.drawImage(blossoms, 0, 5, 480, 480);
  context.translate(1600, height);
  context.rotate(Math.PI);
  context.drawImage(blossoms, 0, 5, 550, 550);
  context.restore();

  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = "#a16676";
  context.font = '400 88px "Great Vibes", cursive';
  context.fillText("For you, with love", 800, 290);
  context.fillStyle = "#612b40";
  drawWish(context, gift.wish || "A little surprise for you");
  context.strokeStyle = "#c5a059";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(560, 960);
  context.lineTo(770, 960);
  context.moveTo(830, 960);
  context.lineTo(1040, 960);
  context.stroke();
  context.fillStyle = "#c5a059";
  context.beginPath();
  context.moveTo(800, 950);
  context.lineTo(810, 960);
  context.lineTo(800, 970);
  context.lineTo(790, 960);
  context.closePath();
  context.fill();

  const quiet = 4;
  const maxSize = dense ? 1050 : 600;
  const moduleSize = Math.floor(maxSize / (qr.modules.size + quiet * 2));
  const qrSize = moduleSize * (qr.modules.size + quiet * 2);
  const left = Math.round((1600 - qrSize) / 2);
  const top = 1190;
  drawQr(context, qr, left, top, moduleSize);
  context.fillStyle = "#92697a";
  context.font = '600 34px "Cormorant Garamond", Georgia, serif';
  context.letterSpacing = "7px";
  context.fillText("SCAN TO UNLOCK", 800, top + qrSize + 78);
  context.letterSpacing = "0px";
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("This browser could not save the gift image.");
  return { canvas, blob };
}
