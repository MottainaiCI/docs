const stages = [...document.querySelectorAll("[data-stage]")].map((section) => ({
  section,
  card: section.querySelector(".home-feature"),
  handoff: section.querySelector(".stage-handoff"),
  status: section.querySelector(".stage-status"),
  link: document.querySelector(`[data-stage-link="${section.dataset.stage}"]`),
}));
const end = document.querySelector("[data-pipeline-end]");
const labels = { complete: "Complete", running: "Running", queued: "Queued" };
let frame;

function updatePipeline() {
  frame = undefined;
  const checkpoint = Math.min(window.innerHeight * 0.4, 320);
  const transferCheckpoint = window.innerHeight * 0.6;
  const positions = stages.map(({ card, handoff }) => ({
    card: card.getBoundingClientRect(),
    handoff: handoff.getBoundingClientRect(),
  }));
  let completed = end?.getBoundingClientRect().top <= window.innerHeight * 0.2 ? stages.length : 0;
  if (completed === 0) {
    for (let index = 1; index < stages.length; index += 1) {
      if (positions[index].card.top <= checkpoint) completed = index;
    }
  }

  for (const [index, stage] of stages.entries()) {
    const { card: bounds, handoff: transfer } = positions[index];
    const state = index < completed ? "complete"
      : index === completed && bounds.top <= checkpoint ? "running"
      : "queued";
    if (stage.section.dataset.state !== state) {
      const label = labels[state];
      stage.section.dataset.state = state;
      stage.link.dataset.state = state;
      stage.status.textContent = label;
      stage.link.querySelector(".stage-status").textContent = label;
      if (state === "running") stage.link.setAttribute("aria-current", "step");
      else stage.link.removeAttribute("aria-current");
    }

    const progress = Math.max(0, Math.min(1, (transferCheckpoint - transfer.top) / transfer.height));
    stage.handoff.style.setProperty("--transfer", progress);
  }
  document.body.dataset.pipelineReady = "";
}

function scheduleUpdate() {
  frame ??= requestAnimationFrame(updatePipeline);
}

if (stages.length) {
  updatePipeline();
  window.addEventListener("scroll", scheduleUpdate, { passive: true });
  window.addEventListener("resize", scheduleUpdate);
}
