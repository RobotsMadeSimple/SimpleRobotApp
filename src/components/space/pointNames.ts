import type { Point } from "@/src/models/robotModels";

/** First unused "Point N" name, so a new teach is one tap away. */
export function suggestPointName(points: Point[], alsoTaken?: ReadonlySet<string>): string {
  const taken = new Set(points.map((p) => p.name));
  let i = points.length + 1;
  while (taken.has(`Point ${i}`) || alsoTaken?.has(`Point ${i}`)) i++;
  return `Point ${i}`;
}
