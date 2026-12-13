const root = document.documentElement;
const themeButton = document.querySelector("#theme-toggle");

function setTheme(dark) {
  root.dataset.theme = dark ? "dark" : "light";
  themeButton.setAttribute("aria-pressed", String(dark));
}

setTheme(root.dataset.theme === "dark");
themeButton.addEventListener("click", () => {
  setTheme(root.dataset.theme !== "dark");
  try {
    localStorage.setItem("mottainai-docs-theme", root.dataset.theme);
  } catch {}
});

const menu = document.querySelector(".menu-button");
const sidebar = document.querySelector("#site-nav");
menu?.addEventListener("click", () => {
  menu.setAttribute("aria-expanded", String(sidebar.classList.toggle("is-open")));
});

const search = document.querySelector("#search");
const query = document.querySelector("#search-query");
const status = document.querySelector("#search-status");
const results = document.querySelector("#search-results");
let indexRequest;

function loadIndex() {
  indexRequest ??= fetch(search.dataset.index)
    .then((response) => {
      if (!response.ok) throw new Error("Search index unavailable");
      return response.json();
    })
    .catch((error) => {
      indexRequest = undefined;
      throw error;
    });
  return indexRequest;
}

document.querySelector("#search-open").addEventListener("click", () => {
  search.showModal();
  query.focus();
});

query.addEventListener("input", async () => {
  const value = query.value.trim().toLowerCase();
  results.replaceChildren();
  status.textContent = "";
  if (!value) return;

  try {
    const pages = await loadIndex();
    if (value !== query.value.trim().toLowerCase()) return;
    const terms = value.split(/\s+/);
    const matches = pages
      .map((page) => {
        const title = page.title.toLowerCase();
        const text = title + " " + page.body.toLowerCase();
        return { page, score: terms.every((term) => text.includes(term))
          ? 1 + terms.filter((term) => title.includes(term)).length
          : 0 };
      })
      .filter(({ score }) => score)
      .sort((a, b) => b.score - a.score);

    status.textContent = matches.length
      ? `${matches.length} ${matches.length === 1 ? "page" : "pages"} found.`
      : "No pages found.";

    for (const { page } of matches) {
      const row = document.createElement("li");
      const link = document.createElement("a");
      link.href = page.url;
      link.textContent = page.title;
      row.append(link);
      results.append(row);
    }
  } catch {
    if (value === query.value.trim().toLowerCase()) status.textContent = "Could not load search.";
  }
});

if (navigator.clipboard) {
  for (const block of document.querySelectorAll(".highlight")) {
    const code = block.querySelector("code");
    if (!code) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "control copy-button";
    button.textContent = "Copy";
    block.prepend(button);
    let feedback;
    button.addEventListener("click", async () => {
      clearTimeout(feedback);
      try {
        await navigator.clipboard.writeText(code.textContent);
        button.textContent = "Copied";
      } catch {
        button.textContent = "Copy failed";
      }
      feedback = setTimeout(() => { button.textContent = "Copy"; }, 1500);
    });
  }
}

if ("IntersectionObserver" in window && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  const reveals = new IntersectionObserver((entries, observer) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.remove("reveal-pending");
      observer.unobserve(entry.target);
    }
  }, { threshold: 0.1 });

  const fragment = document.getElementById(location.hash.slice(1));
  for (const section of document.querySelectorAll(".landing [data-reveal]")) {
    if (section.getBoundingClientRect().top < window.innerHeight || section.contains(fragment)) continue;
    section.classList.add("reveal-pending");
    reveals.observe(section);
  }
}
