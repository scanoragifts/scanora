import "@fontsource/great-vibes/400.css";
import ornamentUrl from "./assets/card-ornament.svg?url";
import giftFrameUrl from "./assets/card-gift-frame.svg?url";
import ribbonUrl from "./assets/card-ribbon.svg?url";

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

function drawFittedText(context, text, { y, width, height, maxSize, minSize, font, weight = 600, maxLines = Infinity }) {
  for (let size = maxSize; size >= minSize; size -= 2) {
    context.font = `${weight} ${size}px ${font}`;
    const lines = linesFor(context, text, width);
    const lineHeight = size * 1.15;
    if (lines.length <= maxLines && lines.length * lineHeight <= height && lines.every((line) => context.measureText(line).width <= width)) {
      lines.forEach((line, index) => context.fillText(line, 800, y + (index - (lines.length - 1) / 2) * lineHeight));
      return;
    }
  }
  throw new Error("This greeting is too long to fit on the card. Please shorten it.");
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

function drawQr(context, qr, left, top, moduleSize, background) {
  const quiet = 4;
  const size = (qr.modules.size + quiet * 2) * moduleSize;
  context.fillStyle = background;
  context.fillRect(left, top, size, size);
  context.fillStyle = "#000";
  for (let row = 0; row < qr.modules.size; row++) {
    for (let column = 0; column < qr.modules.size; column++) {
      if (qr.modules.get(row, column)) {
        context.fillRect(left + (column + quiet) * moduleSize, top + (row + quiet) * moduleSize, moduleSize, moduleSize);
      }
    }
  }
}

async function pngBlob(canvas, message) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error(message);
  return blob;
}

function dateLabel(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return "";
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return "";
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(parsed);
}

export async function makeGiftCard(url, gift, qrCode) {
  const qr = qrFor(url, qrCode);
  const directModule = Math.floor(2400 / (qr.modules.size + 8));
  const directQr = document.createElement("canvas");
  directQr.width = directQr.height = directModule * (qr.modules.size + 8);
  const directContext = directQr.getContext("2d");
  if (!directContext) throw new Error("This browser could not create the QR code.");
  drawQr(directContext, qr, 0, 0, directModule, "#fff");

  const ornament = new Image();
  ornament.src = ornamentUrl;
  const ribbon = new Image();
  ribbon.src = ribbonUrl;
  const giftFrame = new Image();
  giftFrame.src = giftFrameUrl;
  const invitation = gift.template === "wedding";
  const title = invitation ? "You're invited" : gift.template === "love" ? "A moment to share" : "A wish made for you";
  await Promise.all([
    document.fonts.load('600 110px "Cormorant Garamond"', gift.wish || "A special celebration"),
    document.fonts.load('400 160px "Great Vibes"', title),
    document.fonts.load('600 36px "DM Sans"'),
    ornament.decode(),
    ribbon.decode(),
    giftFrame.decode()
  ]);
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  const dense = qr.modules.size > 105;
  canvas.height = dense ? 2700 : 2300;
  const extraHeight = canvas.height - 2300;
  const y = (value) => value <= 500 ? value : value >= 1800 ? value + extraHeight :
    500 + (value - 500) * (1300 + extraHeight) / 1300;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser could not create the gift image.");
  // Extend only the middle so the corners and message panel keep their proportions.
  context.drawImage(ornament, 0, 0, 1600, 500, 0, 0, 1600, 500);
  context.drawImage(ornament, 0, 500, 1600, 1300, 0, 500, 1600, 1300 + extraHeight);
  context.drawImage(ornament, 0, 1800, 1600, 500, 0, 1800 + extraHeight, 1600, 500);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = "#e8d095";
  drawFittedText(context, title, {
    y: y(330), width: 1200, height: 190,
    maxSize: 160, minSize: 80, font: '"Great Vibes", cursive', weight: 400, maxLines: 1
  });

  const moduleSize = Math.floor((dense ? 1260 : 850) / (qr.modules.size + 8));
  const qrSize = moduleSize * (qr.modules.size + 8);
  const left = Math.round((1600 - qrSize) / 2);
  const top = Math.round(y(1210) - qrSize / 2);
  const framePadding = Math.min(150, left - 90, Math.floor(y(1783) - top - qrSize - 45));
  context.drawImage(giftFrame, left - framePadding, top - framePadding,
    qrSize + framePadding * 2, qrSize + framePadding * 2);
  context.fillStyle = "#d1ad6a";
  context.fillRect(left - 48, top - 48, qrSize + 96, qrSize + 96);
  context.fillStyle = "#fffdf2";
  context.fillRect(left - 40, top - 40, qrSize + 80, qrSize + 80);
  drawQr(context, qr, left, top, moduleSize, "#fffdf2");
  context.drawImage(ribbon, 560, top - 217, 480, 212);
  context.fillStyle = "#e6ce93";
  context.font = '600 31px "DM Sans", sans-serif';
  context.fillText(invitation ? "SCAN TO OPEN YOUR INVITATION" : "SCAN TO OPEN YOUR GIFT", 800, y(1783));

  context.fillStyle = "#927040";
  context.font = '600 30px "DM Sans", sans-serif';
  context.fillText(invitation ? "JOIN US FOR" : gift.template === "love" ? "CELEBRATING" : "A LITTLE NOTE FOR YOU", 800, y(1864));
  context.fillStyle = "#142c41";
  drawFittedText(context, gift.wish || (invitation ? "A special celebration" : "A little surprise for you"), {
    y: y(invitation ? 1978 : 1990), width: 1060, height: invitation ? 166 : 225,
    maxSize: 106, minSize: 28, font: '"Cormorant Garamond", Georgia, serif'
  });
  if (invitation) {
    const hosts = gift.invitation === 1 ? gift.hosts : [gift.partner2, gift.partner1].filter(Boolean).join(" & ");
    const details = [hosts, dateLabel(gift.date)].filter(Boolean).join("  ·  ");
    if (details) drawFittedText(context, details, {
      y: y(2085), width: 1080, height: 58, maxSize: 36, minSize: 20, font: '"DM Sans", sans-serif', weight: 500
    });
  }
  context.fillStyle = "#dbc17f";
  context.font = '600 31px "DM Sans", sans-serif';
  context.fillText(invitation ? "A CELEBRATION AWAITS" : "A LITTLE MOMENT, MADE MEANINGFUL", 800, y(2190));

  const [blob, qrBlob] = await Promise.all([
    pngBlob(canvas, "This browser could not save the gift image."),
    pngBlob(directQr, "This browser could not save the QR code.")
  ]);
  return { canvas, blob, qrBlob };
}
