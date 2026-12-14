import { CanvasTextMetrics, TextStyle, Text } from 'pixi.js';
import { limitLines } from '@/utils/spanBarLayout';

export function getText(text: string, color: number, size: number): Text {
  const style = new TextStyle({
    fontFamily: 'Arial',
    fontSize: size,
    fill: color,
  });

  const rowText = new Text({
    text: text,
    style: style,
  });
  return rowText;
}

export function getTruncatedText(
  text: string,
  color: number,
  maxWidth: number,
  size: number,
): Text {
  const style = new TextStyle({
    fontFamily: 'Arial',
    fontSize: size,
    fill: color,
  });

  const t = truncateText(text, style, maxWidth);

  return new Text({
    text: t,
    style: style,
  });
}

// Wraps text to maxWidth on at most maxLines lines (limitLines), breaking a
// word that is too long for a line. When the text doesn't fit, the last line
// ends in "...". The lines come back joined with '\n', for a style that
// doesn't wrap.
export function wrapText(text: string, style: TextStyle, maxWidth: number, maxLines: number) {
  const wrapStyle = style.clone();
  wrapStyle.wordWrap = true;
  wrapStyle.wordWrapWidth = maxWidth;
  wrapStyle.breakWords = true;
  wrapStyle.whiteSpace = 'normal';

  const lines = CanvasTextMetrics.measureText(text, wrapStyle).lines;
  return limitLines(lines, maxLines, (rest) => truncateText(rest, style, maxWidth));
}

export function truncateText(text: string, style: TextStyle, maxWidth: number) {
  const metrics = CanvasTextMetrics.measureText(text, style);

  if (metrics.width <= maxWidth) return text;

  let currentText = text;
  while (
    currentText.length > 0 &&
    CanvasTextMetrics.measureText(currentText + '...', style).width > maxWidth
  ) {
    currentText = currentText.substring(0, currentText.length - 1);
  }

  return currentText + '...';
}
