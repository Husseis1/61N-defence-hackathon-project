import { fetchFmiForecast } from "./src/lib/fmi.js";

async function main() {
  const points = await fetchFmiForecast(60.2, 21.8);
  console.log("Points returned:", points.length);
  if (points.length > 0) {
    console.log("First:", JSON.stringify(points[0]));
    console.log("Last:", JSON.stringify(points[points.length - 1]));
  }
}
main();
