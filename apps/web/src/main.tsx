import React from "react";
import { createRoot } from "react-dom/client";
import { Ion } from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import "./styles.css";
import { App } from "./App";

Ion.defaultAccessToken = import.meta.env.CESIUM_ION_TOKEN ?? "";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
