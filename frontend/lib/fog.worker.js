import { createFog } from "./fog";

/** Messages are `{ type, value }`: "start" with the canvas, then the methods of the fog by name. */
let fog = null;

self.onmessage = ({ data: { type, value } }) => {
  if (type === "start") fog = createFog(value.canvas, value);
  else fog?.[type](value);
};
