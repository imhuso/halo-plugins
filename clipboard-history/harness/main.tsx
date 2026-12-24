// @ts-nocheck
import "./mock";
import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "../src/view/App";
import "../src/view/styles.css";

createRoot(document.getElementById("app") as HTMLElement).render(<App />);
