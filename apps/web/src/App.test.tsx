import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { App } from "./App";

vi.mock("./api", () => ({
  getAois: () =>
    Promise.resolve([
      {
        id: "lapland",
        name: "Lapland",
        center: [67.8, 26.1],
        bbox: [20.6, 66, 30.2, 69.4],
        description: "Sparse arctic terrain",
      },
    ]),
  getLayers: () => Promise.resolve({}),
  getSatellites: () => Promise.resolve({ positions: [], overpasses: [] }),
  sendChat: vi.fn(),
}));

vi.mock("./components/Globe", () => ({
  Globe: () => <div>globe</div>,
}));

describe("App", () => {
  it("renders mission controls", async () => {
    render(<App />);
    expect(await screen.findByText("Lapland")).toBeInTheDocument();
    expect(screen.getByText("Mission AI")).toBeInTheDocument();
    expect(screen.getByText("Layers")).toBeInTheDocument();
  });
});
