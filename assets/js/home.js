import { initHome } from "./packing.js";
import { dotify } from "./dotmatrix.js";
import { loadSite, projectUrl, asset, esc, statusLabel, navOnScroll, reveal, footer, pubRow, researchItems } from "./data.js";

navOnScroll();
dotify();

loadSite().then((site) => {
  const projects = site.projects.slice().sort((a, b) => (b.updated || "").localeCompare(a.updated || ""));

  document.querySelector("#cards").innerHTML = projects.map((p, i) => `
    <li><a href="${projectUrl(p)}">
      <span class="i">[${String(i + 1).padStart(2, "0")}]</span>
      <span class="th">${p.cover ? `<img src="${esc(asset(p.cover))}" alt="" loading="lazy">` : ""}</span>
      <div><h3>${esc(p.title)}</h3><p>${esc(p.tagline || "")}</p></div>
      <span class="m">${esc(p.theme || "")}</span>
      <span class="status ${p.status === "ongoing" ? "ongoing" : ""}">${esc(statusLabel(p))}</span>
      <span class="arrow">→</span>
    </a></li>`).join("");

  const { papers, projects: items } = researchItems(site);
  const latest = [...papers, ...items].slice(0, 4);
  document.querySelector("#latest").innerHTML = latest.map((x) => pubRow(x, site)).join("");

  footer(site);
  reveal();
});

initHome().catch((e) => {
  console.error(e);
  document.querySelector(".home-stage").classList.add("no-webgl");
});
