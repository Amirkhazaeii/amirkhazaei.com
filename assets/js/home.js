import { initHome } from "./packing.js";
import { swarmify } from "./swarm.js";
import { loadSite, projectUrl, esc, navOnScroll, paintHues } from "./data.js";

navOnScroll();
swarmify();

loadSite().then((site) => {
  // most recent first, the same order that sets the bubble sizes
  const projects = site.projects.slice().sort((a, b) => (b.updated || "").localeCompare(a.updated || ""));
  const index = document.querySelector("#index");
  index.innerHTML = projects.map((p, i) => `
    <li><a href="${projectUrl(p)}" data-slug="${esc(p.slug)}" data-hue-rank="${i}">
      <span class="n">${String(i + 1).padStart(2, "0")}</span>
      <span class="t">${esc(p.title)}</span>
      <span class="m">${esc(p.theme || "")}</span>
      <span class="d ${p.status === "ongoing" ? "on" : ""}" title="${p.status === "ongoing" ? "Ongoing" : "Completed"}"></span>
    </a></li>`).join("");
  paintHues(index);

  initHome(site, index).catch((e) => {
    console.error(e);
    document.querySelector(".home-stage").classList.add("no-webgl");
  });
});
