// CI Story Studio deck build script. Copied into a PPTX Builder project folder as build.ts next to data.json and run with
// `npm run cli -- build --script projects/<name>/build.ts`. All wording, fitting and tier rules are decided upstream in
// CI Story Studio (src/deck/index.mjs); this script only draws.
import path from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CustomSlide, C, FONTS, LAYOUT, Presentation } from "../../src/index.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const D: any = JSON.parse(readFileSync(path.join(HERE, "data.json"), "utf8"));
const B: any = D.brand;
const TEMPLATES = path.resolve(HERE, "..", "..", "templates");
const FONTS_USED = [FONTS.sans, FONTS.serif];
const RIGHT = LAYOUT.LM + LAYOUT.CW;

function addMarker(slide: any, light = true) {
  if (!D.marker) return;
  slide.addText(D.marker, {
    x: LAYOUT.LM, y: LAYOUT.height - 0.56, w: 4.4, h: 0.3, fontSize: 9, fontFace: FONTS.serif,
    color: light ? B.coral : "FFFFFF", align: "center", valign: "middle", margin: 0,
    shape: "roundRect", rectRadius: 0.15, line: { color: light ? B.coral : "FFFFFF", width: 0.75 }
  });
}

async function badgeWithIcon(slide: any, helpers: any, icon: string, x: number, y: number, d: number, stops: [string, string] | null = null) {
  helpers.addGradientShape(slide, "ellipse", { x, y, w: d, h: d }, stops ? { stops } : {});
  const pad = d * 0.26;
  await helpers.addIcon(slide, icon, { x: x + pad, y: y + pad, w: d - 2 * pad, h: d - 2 * pad }, { color: "FFFFFF" });
}

function card(slide: any, box: { x: number; y: number; w: number; h: number }, fill = "FFFFFF") {
  slide.addShape("roundRect", { ...box, fill: { color: fill }, line: { color: C.grey30, width: 0.75 }, rectRadius: 0.12 });
}

function bullets(items: string[], pt: number, opts: Record<string, unknown> = {}) {
  return items.map((t, i) => ({
    text: t,
    options: { bullet: { indent: Math.round(pt * 1.1) }, breakLine: i < items.length - 1, paraSpaceAfter: Math.round(pt * 0.55), ...opts }
  }));
}

// ---------- slides ----------

function challengeSlide(s: any) {
  return new CustomSlide({
    name: "cz-challenge", requiredFonts: FONTS_USED,
    draw({ slide, helpers, pageNum }) {
      slide.background = { color: C.white };
      helpers.addHeader(slide, s.title, { context: s.context });
      const hasStats = s.stats.length > 0;
      const leftW = hasStats ? 7.25 : LAYOUT.CW;
      slide.addText(bullets(s.points, s.pointsPt), { x: LAYOUT.LM, y: 1.85, w: leftW, h: 2.55, fontSize: s.pointsPt, fontFace: FONTS.sans, color: C.ink, valign: "top", margin: 0, lineSpacingMultiple: 1.1 });
      if (s.body) slide.addText(s.body, { x: LAYOUT.LM, y: 4.55, w: leftW, h: 2.1, fontSize: s.bodyPt, fontFace: FONTS.sans, color: B.muted, valign: "top", margin: 0, lineSpacingMultiple: 1.2 });
      s.stats.forEach((st: any, i: number) => {
        const y = 1.85 + i * 2.4;
        slide.addShape("roundRect", { x: 8.3, y, w: RIGHT - 8.3, h: 2.15, fill: { color: C.grey10 }, line: { type: "none" }, rectRadius: 0.1 });
        slide.addShape("rect", { x: 8.3, y: y + 0.28, w: 0.07, h: 1.6, fill: { color: C.accent }, line: { type: "none" } });
        slide.addText(st.value, { x: 8.6, y: y + 0.22, w: RIGHT - 8.85, h: 0.95, fontSize: st.valuePt, fontFace: FONTS.serif, color: C.accent, margin: 0, valign: "middle" });
        slide.addText(st.label, { x: 8.6, y: y + 1.18, w: RIGHT - 8.85, h: 0.85, fontSize: st.labelPt, fontFace: FONTS.sans, color: C.ink, margin: 0, valign: "top" });
      });
      addMarker(slide);
      helpers.addFooter(slide, pageNum);
    }
  });
}

function beforeSlide(s: any) {
  return new CustomSlide({
    name: "cz-before", requiredFonts: FONTS_USED,
    async draw({ slide, helpers, pageNum }) {
      slide.background = { color: C.white };
      helpers.addHeader(slide, s.title, { context: s.context });
      const quote = s.quote;
      const cols = s.cols;
      const rows = Math.ceil(s.items.length / cols);
      const gap = 0.25;
      const cw = (s.gridW - gap * (cols - 1)) / cols;
      const ch = (4.75 - gap * (rows - 1)) / rows;
      for (const [i, item] of s.items.entries()) {
        const x = LAYOUT.LM + (i % cols) * (cw + gap);
        const y = 1.85 + Math.floor(i / cols) * (ch + gap);
        card(slide, { x, y, w: cw, h: ch });
        const d = Math.min(0.55, ch - 0.4);
        await badgeWithIcon(slide, helpers, item.icon, x + 0.25, y + (rows > 2 ? (ch - d) / 2 : 0.25), d);
        slide.addText(item.text, { x: x + 1.0, y: y + 0.15, w: cw - 1.25, h: ch - 0.3, fontSize: s.itemPt, fontFace: FONTS.sans, color: C.ink, valign: rows > 2 ? "middle" : "top", margin: 0, lineSpacingMultiple: 1.15 });
      }
      if (quote) {
        const qx = LAYOUT.LM + s.gridW + 0.45;
        const qh = quote.height + 0.75;
        slide.addShape("rect", { x: qx, y: 1.95, w: 0.06, h: qh, fill: { color: B.quoteBar }, line: { type: "none" } });
        slide.addText(`\u201C${quote.text}\u201D`, { x: qx + 0.3, y: 1.85, w: RIGHT - qx - 0.3, h: quote.height, fontSize: quote.pt, fontFace: FONTS.serif, color: B.quote, valign: "top", margin: 0, lineSpacingMultiple: 1.15 });
        slide.addText(quote.attribution, { x: qx + 0.3, y: 1.95 + quote.height, w: RIGHT - qx - 0.3, h: 0.6, fontSize: 12, fontFace: FONTS.serif, color: B.quote, valign: "top", margin: 0 });
      }
      addMarker(slide);
      helpers.addFooter(slide, pageNum);
    }
  });
}

function iconCardsSlide(s: any, name: string) {
  return new CustomSlide({
    name, requiredFonts: FONTS_USED,
    async draw({ slide, helpers, pageNum }) {
      slide.background = { color: C.white };
      helpers.addHeader(slide, s.title, { context: s.context });
      const n = s.items.length;
      const gap = 0.3;
      const cw = (LAYOUT.CW - gap * (n - 1)) / n;
      const ch = s.cardH ?? (s.footer ? 3.6 : 4.75);
      const top = s.cardH ? 1.85 + Math.max(0, (4.75 - ch) / 2) : 1.85;
      for (const [i, item] of s.items.entries()) {
        const x = LAYOUT.LM + i * (cw + gap);
        card(slide, { x, y: top, w: cw, h: ch });
        await badgeWithIcon(slide, helpers, item.icon, x + 0.3, top + 0.3, 0.7);
        slide.addText(item.title, { x: x + 0.3, y: top + 1.2, w: cw - 0.6, h: 0.7, fontSize: s.titlePt, fontFace: FONTS.serif, color: C.ink, valign: "top", margin: 0 });
        slide.addText(item.text, { x: x + 0.3, y: top + 1.85, w: cw - 0.6, h: ch - 2.05, fontSize: s.textPt, fontFace: FONTS.sans, color: C.ink, valign: "top", margin: 0, lineSpacingMultiple: 1.15 });
      }
      if (s.footer) {
        slide.addShape("roundRect", { x: LAYOUT.LM, y: 5.7, w: LAYOUT.CW, h: 0.95, fill: { color: B.cardTint }, line: { type: "none" }, rectRadius: 0.1 });
        slide.addText(s.footer, { x: LAYOUT.LM + 0.3, y: 5.7, w: LAYOUT.CW - 0.6, h: 0.95, fontSize: s.footerPt, fontFace: FONTS.sans, color: C.ink, valign: "middle", margin: 0 });
      }
      addMarker(slide);
      helpers.addFooter(slide, pageNum);
    }
  });
}

function resultsSlide(s: any) {
  return new CustomSlide({
    name: "cz-results", requiredFonts: FONTS_USED,
    async draw({ slide, helpers, pageNum }) {
      slide.background = { color: C.white };
      helpers.addHeader(slide, s.title, { context: s.context });
      const n = s.metrics.length;
      const gap = 0.3;
      const cw = (LAYOUT.CW - gap * (n - 1)) / n;
      for (const [i, m] of s.metrics.entries()) {
        const x = LAYOUT.LM + i * (cw + gap);
        slide.addShape("roundRect", { x, y: 1.85, w: cw, h: 2.35, fill: { color: B.cardTint }, line: { type: "none" }, rectRadius: 0.1 });
        slide.addText(m.value, { x: x + 0.3, y: 2.0, w: cw - 0.6, h: 0.95, fontSize: s.valuePt, fontFace: FONTS.serif, color: C.accent, margin: 0, valign: "middle" });
        slide.addText(m.label, { x: x + 0.3, y: 2.95, w: cw - 0.6, h: 0.75, fontSize: s.labelPt, fontFace: FONTS.sans, color: C.ink, margin: 0, valign: "top" });
        if (m.trend) slide.addText(m.trend, { x: x + 0.3, y: 3.7, w: cw - 0.6, h: 0.35, fontSize: 10, fontFace: FONTS.sans, color: B.muted, margin: 0, valign: "top" });
      }
      if (s.accomplished.length) {
        slide.addText(s.accomplishedHeading, { x: LAYOUT.LM, y: 4.5, w: LAYOUT.CW, h: 0.4, fontSize: 14, fontFace: FONTS.serif, color: B.plum, margin: 0 });
        const half = Math.ceil(s.accomplished.length / 2);
        const cols = [s.accomplished.slice(0, half), s.accomplished.slice(half)];
        for (const [c, items] of cols.entries()) {
          for (const [j, text] of items.entries()) {
            const x = LAYOUT.LM + c * (LAYOUT.CW / 2 + 0.1);
            const y = 5.0 + j * 0.72;
            await helpers.addIcon(slide, "check", { x, y: y + 0.04, w: 0.26, h: 0.26 }, { color: B.plum });
            slide.addText(text, { x: x + 0.42, y, w: LAYOUT.CW / 2 - 0.6, h: 0.66, fontSize: s.accomplishedPt, fontFace: FONTS.sans, color: C.ink, valign: "top", margin: 0 });
          }
        }
      }
      addMarker(slide);
      helpers.addFooter(slide, pageNum);
    }
  });
}

function powerSlide(s: any) {
  return new CustomSlide({
    name: "cz-power", requiredFonts: FONTS_USED,
    draw({ slide, helpers, pageNum }) {
      slide.background = { color: B.navy };
      slide.addShape("rect", { x: 0, y: 0, w: LAYOUT.width, h: 0.09, fill: { type: "solid", color: B.ruleMid }, line: { type: "none" }, objectName: "brand-rule" });
      slide.addText(s.title, { x: LAYOUT.LM, y: 0.75, w: 3.9, h: 3.4, fontSize: 32, fontFace: "Segoe UI Light", color: B.sky, align: "right", valign: "top", margin: 0, lineSpacingMultiple: 0.95 });
      s.items.forEach((it: any, i: number) => {
        slide.addText(`${i + 1}.`, { x: 5.0, y: it.y, w: 0.6, h: 0.5, fontSize: 22, fontFace: FONTS.serif, color: B.sky, margin: 0, valign: "top" });
        slide.addText([
          { text: it.lead + " ", options: { bold: true, color: B.sky } },
          { text: it.text, options: { color: "FFFFFF" } }
        ], { x: 5.7, y: it.y + 0.03, w: RIGHT - 5.7, h: it.h, fontSize: s.itemPt, fontFace: FONTS.sans, valign: "top", margin: 0, lineSpacingMultiple: 1.15 });
      });
      if (s.audience) {
        slide.addShape("roundRect", { x: LAYOUT.LM, y: 5.25, w: LAYOUT.CW, h: 1.45, fill: { color: "FFFFFF", transparency: 90 }, line: { color: B.sky, width: 0.75 }, rectRadius: 0.1 });
        slide.addText(s.audience.heading, { x: LAYOUT.LM + 0.3, y: 5.38, w: 3.2, h: 0.4, fontSize: 14, fontFace: FONTS.serif, color: B.sky, margin: 0 });
        slide.addText(s.audience.angle, { x: LAYOUT.LM + 0.3, y: 5.78, w: LAYOUT.CW - 0.6, h: 0.55, fontSize: s.audience.pt, fontFace: FONTS.sans, color: "FFFFFF", margin: 0, valign: "top" });
        if (s.audience.ask) slide.addText(s.audience.ask, { x: LAYOUT.LM + 0.3, y: 6.3, w: LAYOUT.CW - 0.6, h: 0.35, fontSize: 12, italic: true, fontFace: FONTS.sans, color: B.sky, margin: 0, valign: "top" });
      }
      addMarker(slide, false);
      helpers.addFooter(slide, pageNum, { light: false });
    }
  });
}

function closeSlide(s: any) {
  return new CustomSlide({
    name: "cz-close", requiredFonts: FONTS_USED,
    draw({ slide, helpers, pageNum }) {
      slide.background = { color: C.white };
      slide.addImage({ path: B.logo, x: LAYOUT.LM, y: 0.55, w: 1.45, h: 0.31, altText: "Microsoft logo" });
      let y0 = 1.6;
      let top = 1.2;
      if (s.quote) {
        slide.addShape("rect", { x: LAYOUT.LM, y: 1.45, w: 0.07, h: s.quote.height + 0.75, fill: { color: B.quoteBar }, line: { type: "none" } });
        slide.addText(`\u201C${s.quote.text}\u201D`, { x: LAYOUT.LM + 0.4, y: 1.35, w: 10.8, h: s.quote.height, fontSize: s.quote.pt, fontFace: FONTS.serif, color: B.quote, valign: "top", margin: 0, lineSpacingMultiple: 1.1 });
        slide.addText(s.quote.attribution, { x: LAYOUT.LM + 0.4, y: 1.5 + s.quote.height, w: 10.8, h: 0.45, fontSize: 14, fontFace: FONTS.serif, color: B.quote, margin: 0 });
        y0 = Math.max(3.9, 2.75 + s.quote.height);
        top = 2.2 + s.quote.height;
      } else if (s.discuss) {
        slide.addText("Let's discuss", { x: LAYOUT.LM, y: 1.45, w: 8, h: 0.5, fontSize: 18, fontFace: FONTS.serif, color: C.accent, margin: 0 });
        slide.addShape("rect", { x: LAYOUT.LM, y: 2.1, w: 0.07, h: s.discussH - 0.2, fill: { color: B.quoteBar }, line: { type: "none" } });
        slide.addText(s.discuss, { x: LAYOUT.LM + 0.4, y: 2.0, w: 10.8, h: s.discussH, fontSize: s.discussPt, fontFace: FONTS.serif, color: B.quote, valign: "middle", margin: 0 });
        y0 = Math.max(4.35, 2.65 + s.discussH);
        top = 2.15 + s.discussH;
      }
      if (s.lesson) {
        const ly = top + 0.25;
        slide.addShape("rect", { x: LAYOUT.LM, y: ly, w: LAYOUT.CW, h: s.lesson.h, fill: { color: B.cardTint }, line: { type: "none" } });
        slide.addShape("rect", { x: LAYOUT.LM, y: ly, w: 0.07, h: s.lesson.h, fill: { color: B.plum }, line: { type: "none" } });
        slide.addText(s.lesson.heading, { x: LAYOUT.LM + 0.35, y: ly + 0.13, w: 6, h: 0.3, fontSize: 12, fontFace: FONTS.serif, color: B.plum, margin: 0 });
        slide.addText(s.lesson.text, { x: LAYOUT.LM + 0.35, y: ly + 0.45, w: 11.6, h: s.lesson.h - 0.52, fontSize: s.lesson.pt, fontFace: FONTS.serif, color: C.accent, valign: "top", margin: 0, lineSpacingMultiple: 1.05 });
        y0 = ly + s.lesson.h + 0.3;
      }
      if (s.next) {
        slide.addText(s.nextHeading, { x: LAYOUT.LM, y: y0, w: 6, h: 0.4, fontSize: 14, fontFace: FONTS.serif, color: C.accent, margin: 0 });
        slide.addText(s.next, { x: LAYOUT.LM, y: y0 + 0.42, w: 7.4, h: 1.1, fontSize: 14, fontFace: FONTS.sans, color: C.ink, margin: 0, valign: "top" });
      }
      if (s.contacts.length) {
        slide.addText("To learn more", { x: 8.6, y: y0, w: RIGHT - 8.6, h: 0.4, fontSize: 14, fontFace: FONTS.serif, color: C.accent, margin: 0 });
        slide.addText(s.contacts.join("\n"), { x: 8.6, y: y0 + 0.42, w: RIGHT - 8.6, h: 1.1, fontSize: 12, fontFace: FONTS.sans, color: C.ink, margin: 0, valign: "top" });
      }
      slide.addText(D.label, { x: LAYOUT.LM, y: LAYOUT.height - 0.95, w: 6, h: 0.3, fontSize: 11, fontFace: FONTS.serif, color: B.muted, margin: 0 });
      addMarker(slide);
      helpers.addFooter(slide, pageNum);
    }
  });
}

// ---------- the one-slide case study ----------

// Left to right: the challenge, what we did, the impact, then the CI lesson as a band. Every size comes from data.json
// and every color from the theme's case-slide roles (B.slide), so a dark theme turns the slide black.
function caseSlide(s: any) {
  const S = B.slide;
  return new CustomSlide({
    name: "cz-case-slide", requiredFonts: FONTS_USED,
    async draw({ slide, helpers }) {
      slide.background = { color: S.bg };
      const L = LAYOUT.LM;
      const W = LAYOUT.CW;
      slide.addText(s.eyebrow, { x: L, y: 0.4, w: 10, h: 0.3, fontSize: 10.5, fontFace: FONTS.serif, color: S.accent, charSpacing: 1.5, margin: 0, valign: "middle" });
      slide.addText(s.title, { x: L, y: 0.76, w: W, h: 0.95, fontSize: s.titlePt, fontFace: FONTS.serif, color: S.title, margin: 0, valign: "top", lineSpacingMultiple: 0.95 });

      // The three parts: numbered badges on a path, each heading on a backing so the path shows only between them.
      const cx = s.columns.x;
      const cw = s.columns.w;
      const top = s.columns.top;
      const d = 0.44;
      slide.addShape("line", { x: cx[0] + d / 2, y: top + d / 2, w: cx[2] - cx[0], h: 0, line: { color: S.rule, width: 1.25 } });
      for (const [i, heading] of s.columns.headings.entries()) {
        slide.addShape("rect", { x: cx[i] + d / 2, y: top, w: cw - d / 2, h: d, fill: { color: S.headingBacking }, line: { type: "none" } });
        helpers.addGradientShape(slide, "ellipse", { x: cx[i], y: top, w: d, h: d }, S.badge ? { stops: S.badge } : {});
        slide.addText(String(i + 1), { x: cx[i], y: top, w: d, h: d, fontSize: 14, fontFace: FONTS.serif, color: "FFFFFF", align: "center", valign: "middle", margin: 0 });
        slide.addText(heading, { x: cx[i] + d + 0.14, y: top, w: cw - d - 0.14, h: d, fontSize: 16, fontFace: FONTS.serif, color: S.title, margin: 0, valign: "middle" });
      }

      // 1. The challenge.
      slide.addText(s.context.text, { x: cx[0], y: s.context.y, w: cw, h: s.context.h, fontSize: s.context.pt, fontFace: FONTS.sans, color: S.text, margin: 0, valign: "top", lineSpacingMultiple: 1.08 });
      if (s.stat) {
        const b = s.stat.box;
        slide.addShape("roundRect", { x: b.x, y: b.y, w: b.w, h: b.h, fill: { color: S.panel }, line: { type: "none" }, rectRadius: 0.08 });
        slide.addText(s.stat.value, { x: b.x + 0.2, y: b.y + 0.1, w: s.stat.valueW, h: b.h - 0.2, fontSize: s.stat.valuePt, fontFace: FONTS.serif, color: S.problem, margin: 0, valign: "middle" });
        slide.addText(s.stat.label, { x: b.x + 0.25 + s.stat.valueW, y: b.y + 0.08, w: b.w - s.stat.valueW - 0.45, h: b.h - 0.16, fontSize: s.stat.labelPt, fontFace: FONTS.sans, color: S.text, margin: 0, valign: "middle" });
      }
      if (s.points) slide.addText(bullets(s.points.items, s.points.pt), { x: cx[0], y: s.points.y, w: cw, h: s.points.h, fontSize: s.points.pt, fontFace: FONTS.sans, color: S.text, valign: "top", margin: 0, lineSpacingMultiple: 1.05 });

      // 2. What we did: the CI method path.
      for (const m of s.methods.rows) {
        await badgeWithIcon(slide, helpers, m.icon, cx[1], m.y + 0.02, 0.42, S.badge);
        slide.addText([
          { text: m.name, options: { fontFace: FONTS.serif, color: S.title, fontSize: s.methods.pt + 1, breakLine: true } },
          { text: m.text, options: { fontFace: FONTS.sans, color: S.text, fontSize: s.methods.pt } }
        ], { x: cx[1] + 0.58, y: m.y - 0.02, w: cw - 0.6, h: s.methods.row - 0.06, margin: 0, valign: "top", lineSpacingMultiple: 1.04 });
      }

      // One real artifact, labeled as coming from the work.
      if (s.artifact) {
        const a = s.artifact;
        slide.addImage({ path: a.path, x: a.x, y: a.y, w: a.w, h: a.h, altText: a.caption ?? a.tag });
        slide.addShape("rect", { x: a.x, y: a.y, w: a.w, h: a.h, fill: { color: "FFFFFF", transparency: 100 }, line: { color: S.rule, width: 0.75 } });
        slide.addText(a.tag.toUpperCase(), { x: a.x, y: a.footY, w: 1.05, h: 0.24, fontSize: 7, fontFace: FONTS.serif, color: "FFFFFF", align: "center", valign: "middle", margin: 0, charSpacing: 1, shape: "roundRect", rectRadius: 0.12, fill: { color: S.tag } });
        if (a.caption) slide.addText(a.caption, { x: a.x + 1.15, y: a.footY - 0.01, w: cw - 1.15, h: 0.26, fontSize: a.captionPt, fontFace: FONTS.sans, color: S.muted, margin: 0, valign: "middle" });
      }

      // 3. The impact: the hero numbers, then what changed.
      for (const m of s.hero.items) {
        slide.addShape("roundRect", { x: cx[2], y: m.y, w: cw, h: s.hero.cardH, fill: { color: S.card }, line: { type: "none" }, rectRadius: 0.08 });
        slide.addShape("rect", { x: cx[2], y: m.y + 0.2, w: 0.06, h: s.hero.cardH - 0.4, fill: { color: S.bar }, line: { type: "none" } });
        slide.addText(m.value, { x: cx[2] + 0.25, y: m.y + 0.08, w: cw - 0.45, h: 0.66, fontSize: m.valuePt, fontFace: FONTS.serif, color: S.figure, margin: 0, valign: "middle" });
        slide.addText(m.label, { x: cx[2] + 0.25, y: m.y + 0.74, w: cw - 0.45, h: 0.5, fontSize: m.labelPt, fontFace: FONTS.sans, color: S.text, margin: 0, valign: "top" });
      }
      if (s.change) {
        slide.addText(s.change.heading, { x: cx[2], y: s.change.y, w: cw, h: 0.28, fontSize: 11, fontFace: FONTS.serif, color: S.accent, margin: 0, valign: "top" });
        slide.addText(s.change.text, { x: cx[2], y: s.change.y + 0.3, w: cw, h: 6.02 - s.change.y - 0.3, fontSize: s.change.pt, fontFace: FONTS.sans, color: S.text, margin: 0, valign: "top" });
      }

      // The CI lesson closes the slide.
      if (s.lesson) {
        slide.addShape("rect", { x: L, y: 6.2, w: W, h: 0.66, fill: { color: S.card }, line: { type: "none" } });
        slide.addShape("rect", { x: L, y: 6.2, w: 0.07, h: 0.66, fill: { color: S.accent }, line: { type: "none" } });
        slide.addText(s.lesson.label, { x: L + 0.25, y: 6.2, w: 1.55, h: 0.66, fontSize: 11, fontFace: FONTS.serif, color: S.accent, margin: 0, valign: "middle" });
        slide.addText(s.lesson.text, { x: L + 1.85, y: 6.23, w: W - 2.05, h: 0.6, fontSize: s.lesson.pt, fontFace: FONTS.serif, color: S.title, margin: 0, valign: "middle", lineSpacingMultiple: 1.0 });
      }
      addMarker(slide);
      slide.addImage({ path: S.logo, x: L + W - 1.1, y: 7.02, w: 1.1, h: 0.235, altText: "Microsoft logo" });
    }
  });
}

// ---------- decks ----------

if (D.caseSlide) {
  const caseDeck = new Presentation({ title: `${D.title} (case slide)`, templateLibrary: TEMPLATES, projectDir: HERE });
  caseDeck.addCustomSlide(caseSlide(D.caseSlide));
  await caseDeck.render({ output: D.output.caseSlide, progress: false });
}

if (D.storyDeck) {
  const deck = new Presentation({ title: D.title, templateLibrary: TEMPLATES, projectDir: HERE });
  for (const s of D.storyDeck.slides) {
    if (s.kind === "cover") deck.addSlideFromTemplate({ templateName: "title-cover-gradient", variables: s.variables, overrides: s.overrides });
    else if (s.kind === "challenge") deck.addCustomSlide(challengeSlide(s));
    else if (s.kind === "before") deck.addCustomSlide(beforeSlide(s));
    else if (s.kind === "approach") deck.addCustomSlide(iconCardsSlide(s, "cz-approach"));
    else if (s.kind === "unlocks") deck.addCustomSlide(iconCardsSlide(s, "cz-unlocks"));
    else if (s.kind === "results") deck.addCustomSlide(resultsSlide(s));
    else if (s.kind === "power") deck.addCustomSlide(powerSlide(s));
    else if (s.kind === "close") deck.addCustomSlide(closeSlide(s));
  }
  await deck.render({ output: D.output.storyDeck, progress: false });
}
