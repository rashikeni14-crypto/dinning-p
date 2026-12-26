(() => {
  "use strict";

  const STRATEGY_INFO = {
    naive: {
      title: "Naive Mutex (Deadlock Prone)",
      desc: "Every philosopher grabs their left fork first, then waits for their right fork. If all grab left together, circular deadlock occurs.",
      coffman: { mutual: true, hold: true, preempt: true, circular: true },
    },
    hierarchy: {
      title: "Resource Hierarchy (Dijkstra Ordering)",
      desc: "Every philosopher acquires the lower-indexed fork before the higher-indexed fork, breaking circular wait.",
      coffman: { mutual: true, hold: true, preempt: true, circular: false },
    },
    arbitrator: {
      title: "Waiter / Arbitrator (Max N-1)",
      desc: "A central waiter limits the table to at most N-1 hungry/eating philosophers at once, guaranteeing at least one can eat.",
      coffman: { mutual: true, hold: false, preempt: true, circular: false },
    },
    chandy: {
      title: "Chandy-Misra (Clean / Dirty Tokens)",
      desc: "Forks carry clean/dirty tokens and are transferred fairly on request. Starvation-free and deadlock-free.",
      coffman: { mutual: true, hold: false, preempt: false, circular: false },
    },
  };

  const STATE_COLORS = {
    thinking: () => getCssVar("--state-thinking"),
    hungry: () => getCssVar("--state-hungry"),
    eating: () => getCssVar("--state-eating"),
    deadlocked: () => getCssVar("--state-deadlocked"),
  };

  function getCssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  // DOM Elements
  const el = {
    themeToggleBtn: document.getElementById("themeToggleBtn"),
    themeIcon: document.getElementById("themeIcon"),
    deadlockBanner: document.getElementById("deadlockBanner"),
    deadlockMessage: document.getElementById("deadlockMessage"),
    switchSafeBtn: document.getElementById("switchSafeBtn"),
    bannerResetBtn: document.getElementById("bannerResetBtn"),

    metricTime: document.getElementById("metricTime"),
    metricTicks: document.getElementById("metricTicks"),
    metricMeals: document.getElementById("metricMeals"),
    metricThroughput: document.getElementById("metricThroughput"),
    metricStatus: document.getElementById("metricStatus"),
    metricEatingNow: document.getElementById("metricEatingNow"),
    metricFairness: document.getElementById("metricFairness"),
    metricAvgWait: document.getElementById("metricAvgWait"),
    metricMaxWait: document.getElementById("metricMaxWait"),

    tableSvg: document.getElementById("tableSvg"),
    inspName: document.getElementById("inspName"),
    inspState: document.getElementById("inspState"),
    inspLeft: document.getElementById("inspLeft"),
    inspRight: document.getElementById("inspRight"),
    inspMeals: document.getElementById("inspMeals"),
    inspWait: document.getElementById("inspWait"),

    runBadge: document.getElementById("runBadge"),
    playPauseBtn: document.getElementById("playPauseBtn"),
    stepBtn: document.getElementById("stepBtn"),
    resetBtn: document.getElementById("resetBtn"),
    forceDeadlockBtn: document.getElementById("forceDeadlockBtn"),
    algorithmSelect: document.getElementById("algorithmSelect"),
    countRange: document.getElementById("countRange"),
    countValue: document.getElementById("countValue"),
    speedRange: document.getElementById("speedRange"),
    speedValue: document.getElementById("speedValue"),
    thinkRange: document.getElementById("thinkRange"),
    thinkValue: document.getElementById("thinkValue"),
    eatRange: document.getElementById("eatRange"),
    eatValue: document.getElementById("eatValue"),

    strategyTitle: document.getElementById("strategyTitle"),
    strategyDesc: document.getElementById("strategyDesc"),
    condMutual: document.getElementById("condMutual"),
    condHold: document.getElementById("condHold"),
    condPreempt: document.getElementById("condPreempt"),
    condCircular: document.getElementById("condCircular"),

    mealsChart: document.getElementById("mealsChart"),
    statesChart: document.getElementById("statesChart"),
    timelineChart: document.getElementById("timelineChart"),
    exportCsvBtn: document.getElementById("exportCsvBtn"),

    stateTableBody: document.getElementById("stateTableBody"),
    eventLog: document.getElementById("eventLog"),
    logFilter: document.getElementById("logFilter"),
    clearLogBtn: document.getElementById("clearLogBtn"),
  };

  // Simulation State
  const state = {
    n: 5,
    algorithm: "hierarchy",
    speed: 1,
    avgThink: 4,
    avgEat: 4,
    running: false,
    deadlocked: false,
    ticks: 0,
    selectedPhil: 0,
    philosophers: [],
    forks: [],
    logs: [],
    history: [], // { tick, throughput, avgWait }
    timerId: null,
  };

  function randDuration(avg) {
    return Math.max(1, Math.round(avg * (0.65 + Math.random() * 0.7)));
  }

  function initSimulation() {
    stopLoop();
    state.ticks = 0;
    state.deadlocked = false;
    state.history = [];
    state.logs = [];
    if (state.selectedPhil >= state.n) state.selectedPhil = 0;

    state.forks = Array.from({ length: state.n }, (_, i) => ({
      id: i,
      owner: null, // philosopher id or null
      dirty: true, // used by Chandy-Misra
    }));

    state.philosophers = Array.from({ length: state.n }, (_, i) => ({
      id: i,
      name: `P${i}`,
      status: "thinking", // thinking | hungry | eating | deadlocked
      leftFork: i,
      rightFork: (i + 1) % state.n,
      hasLeft: false,
      hasRight: false,
      waitingForFork: null,
      remaining: randDuration(state.avgThink),
      meals: 0,
      waitCurrent: 0,
      waitTotal: 0,
      waitMax: 0,
      timeInState: { thinking: 0, hungry: 0, eating: 0, deadlocked: 0 },
      lastRequestTick: 0,
    }));

    // In Chandy-Misra, pre-assign each fork to the lower-indexed neighbor as dirty
    if (state.algorithm === "chandy") {
      for (const fork of state.forks) {
        const leftOwner = fork.id;
        const rightOwner = (fork.id + state.n - 1) % state.n;
        fork.owner = Math.min(leftOwner, rightOwner);
        fork.dirty = true;
      }
      syncHeldFlags();
    }

    addLog("system", `Simulation initialized with N=${state.n} philosophers using ${STRATEGY_INFO[state.algorithm].title}.`);
    updateStrategyUI();
    renderAll();
  }

  function syncHeldFlags() {
    for (const p of state.philosophers) {
      p.hasLeft = state.forks[p.leftFork].owner === p.id;
      p.hasRight = state.forks[p.rightFork].owner === p.id;
    }
  }

  function addLog(category, text) {
    state.logs.unshift({
      tick: state.ticks,
      time: (state.ticks * 0.5).toFixed(1) + "s",
      category,
      text,
    });
    if (state.logs.length > 140) state.logs.pop();
  }

  function releaseForks(p) {
    const lf = state.forks[p.leftFork];
    const rf = state.forks[p.rightFork];
    if (state.algorithm === "chandy") {
      lf.dirty = true;
      rf.dirty = true;
      // Keep forks until requested (Chandy-Misra rule)
      return;
    }
    if (lf.owner === p.id) lf.owner = null;
    if (rf.owner === p.id) rf.owner = null;
    p.hasLeft = false;
    p.hasRight = false;
    addLog("fork", `${p.name} released forks F${p.leftFork} & F${p.rightFork}.`);
  }

  function countArbitratorSlots() {
    // Count philosophers currently holding any fork or eating
    return state.philosophers.filter(
      (p) => p.status === "eating" || p.hasLeft || p.hasRight
    ).length;
  }

  function attemptEat(p) {
    const lf = state.forks[p.leftFork];
    const rf = state.forks[p.rightFork];

    if (state.algorithm === "naive") {
      if (!p.hasLeft) {
        if (lf.owner === null) {
          lf.owner = p.id;
          p.hasLeft = true;
          p.waitingForFork = null;
          addLog("fork", `${p.name} picked up left fork F${lf.id}.`);
        } else {
          p.waitingForFork = lf.id;
        }
      }
      if (p.hasLeft && !p.hasRight) {
        if (rf.owner === null) {
          rf.owner = p.id;
          p.hasRight = true;
          p.waitingForFork = null;
          startEating(p);
        } else {
          p.waitingForFork = rf.id;
        }
      }
      return;
    }

    if (state.algorithm === "hierarchy") {
      const firstIdx = Math.min(p.leftFork, p.rightFork);
      const secondIdx = Math.max(p.leftFork, p.rightFork);
      const firstFork = state.forks[firstIdx];
      const secondFork = state.forks[secondIdx];

      if (firstFork.owner !== p.id) {
        if (firstFork.owner === null) {
          firstFork.owner = p.id;
          syncHeldFlags();
          p.waitingForFork = null;
          addLog("fork", `${p.name} acquired lower fork F${firstIdx}.`);
        } else {
          p.waitingForFork = firstIdx;
          return;
        }
      }
      if (secondFork.owner !== p.id) {
        if (secondFork.owner === null) {
          secondFork.owner = p.id;
          syncHeldFlags();
          p.waitingForFork = null;
          startEating(p);
        } else {
          p.waitingForFork = secondIdx;
        }
      }
      return;
    }

    if (state.algorithm === "arbitrator") {
      const alreadyHolding = p.hasLeft || p.hasRight;
      if (!alreadyHolding && countArbitratorSlots() >= state.n - 1) {
        p.waitingForFork = null;
        return; // Waiter pauses entry to keep max N-1 active
      }
      if (lf.owner === null && rf.owner === null) {
        lf.owner = p.id;
        rf.owner = p.id;
        syncHeldFlags();
        p.waitingForFork = null;
        startEating(p);
      } else {
        p.waitingForFork = lf.owner !== null ? lf.id : rf.id;
      }
      return;
    }

    if (state.algorithm === "chandy") {
      // Request missing forks if current owner is not eating and fork is dirty
      for (const f of [lf, rf]) {
        if (f.owner !== p.id) {
          const ownerPhil = state.philosophers[f.owner];
          if (ownerPhil && ownerPhil.status !== "eating" && f.dirty) {
            f.owner = p.id;
            f.dirty = false;
            addLog("fork", `${p.name} received clean fork F${f.id} from ${ownerPhil.name}.`);
          } else {
            p.waitingForFork = f.id;
          }
        }
      }
      syncHeldFlags();
      if (p.hasLeft && p.hasRight) {
        p.waitingForFork = null;
        startEating(p);
      }
    }
  }

  function startEating(p) {
    p.status = "eating";
    p.meals += 1;
    p.remaining = randDuration(state.avgEat);
    p.waitCurrent = 0;
    addLog("eat", `${p.name} started eating (meal #${p.meals}).`);
  }

  function checkDeadlock() {
    if (state.algorithm !== "naive") return false;
    const allHoldingOne = state.philosophers.every(
      (p) => p.hasLeft && !p.hasRight && p.status !== "eating"
    );
    if (allHoldingOne) {
      state.deadlocked = true;
      for (const p of state.philosophers) {
        p.status = "deadlocked";
        p.waitingForFork = p.rightFork;
      }
      stopLoop();
      addLog("system", "DEADLOCK DETECTED: All philosophers hold their left fork and wait on the right fork.");
      return true;
    }
    return false;
  }

  function stepSimulation() {
    if (state.deadlocked) return;

    state.ticks += 1;

    // Shuffle order subtly so no index has permanent bias
    const order = state.philosophers.map((p) => p.id);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }

    for (const id of order) {
      const p = state.philosophers[id];
      p.timeInState[p.status] += 1;

      if (p.status === "thinking") {
        p.remaining -= 1;
        if (p.remaining <= 0) {
          p.status = "hungry";
          p.lastRequestTick = state.ticks;
          p.waitCurrent = 0;
          addLog("wait", `${p.name} is hungry and wants forks F${p.leftFork} & F${p.rightFork}.`);
        }
      } else if (p.status === "eating") {
        p.remaining -= 1;
        if (p.remaining <= 0) {
          releaseForks(p);
          p.status = "thinking";
          p.remaining = randDuration(state.avgThink);
        }
      } else if (p.status === "hungry") {
        p.waitCurrent += 1;
        p.waitTotal += 1;
        if (p.waitCurrent > p.waitMax) p.waitMax = p.waitCurrent;
        attemptEat(p);
      }
    }

    checkDeadlock();

    // Record timeline history every tick
    const metrics = computeMetrics();
    state.history.push({
      tick: state.ticks,
      throughput: metrics.throughput,
      avgWait: metrics.avgWait,
    });
    if (state.history.length > 60) state.history.shift();

    renderAll();
  }

  function demonstrateDeadlock() {
    stopLoop();
    state.algorithm = "naive";
    el.algorithmSelect.value = "naive";
    initSimulation();

    for (const p of state.philosophers) {
      const lf = state.forks[p.leftFork];
      lf.owner = p.id;
      p.hasLeft = true;
      p.hasRight = false;
      p.status = "deadlocked";
      p.waitingForFork = p.rightFork;
      p.waitCurrent += 1;
      p.waitTotal += 1;
      p.waitMax = Math.max(p.waitMax, p.waitCurrent);
      p.timeInState.deadlocked += 1;
    }
    state.ticks = 1;
    state.deadlocked = true;
    addLog("system", "Deadlock demo triggered: all philosophers grabbed their left fork simultaneously.");
    updateStrategyUI();
    renderAll();
  }

  function computeMetrics() {
    const totalMeals = state.philosophers.reduce((sum, p) => sum + p.meals, 0);
    const eatingNow = state.philosophers.filter((p) => p.status === "eating").length;
    const elapsedSec = state.ticks * 0.5;
    const throughput = elapsedSec > 0 ? (totalMeals / elapsedSec) * 10 : 0;

    // Jain's Fairness Index: (sum x_i)^2 / (n * sum x_i^2)
    let fairness = 1;
    if (totalMeals > 0) {
      const sumSq = state.philosophers.reduce((sum, p) => sum + p.meals * p.meals, 0);
      fairness = (totalMeals * totalMeals) / (state.n * sumSq);
    }

    const totalWait = state.philosophers.reduce((sum, p) => sum + p.waitTotal, 0);
    const avgWait = state.n > 0 ? totalWait / state.n : 0;
    const maxWait = Math.max(...state.philosophers.map((p) => p.waitMax), 0);

    return { totalMeals, eatingNow, elapsedSec, throughput, fairness, avgWait, maxWait };
  }

  function startLoop() {
    if (state.running || state.deadlocked) return;
    state.running = true;
    const intervalMs = Math.max(120, Math.round(700 / state.speed));
    state.timerId = setInterval(stepSimulation, intervalMs);
    updateRunControls();
  }

  function stopLoop() {
    state.running = false;
    if (state.timerId !== null) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
    updateRunControls();
  }

  function restartLoopIfRunning() {
    if (state.running) {
      stopLoop();
      startLoop();
    }
  }

  function updateRunControls() {
    if (state.deadlocked) {
      el.playPauseBtn.textContent = "Deadlocked";
      el.playPauseBtn.disabled = true;
      el.runBadge.textContent = "Deadlocked";
      el.runBadge.className = "badge badge-deadlocked";
    } else if (state.running) {
      el.playPauseBtn.textContent = "Pause";
      el.playPauseBtn.disabled = false;
      el.runBadge.textContent = "Running";
      el.runBadge.className = "badge badge-running";
    } else {
      el.playPauseBtn.textContent = "Play";
      el.playPauseBtn.disabled = false;
      el.runBadge.textContent = "Paused";
      el.runBadge.className = "badge badge-idle";
    }
  }

  function updateStrategyUI() {
    const info = STRATEGY_INFO[state.algorithm];
    el.strategyTitle.textContent = info.title;
    el.strategyDesc.textContent = info.desc;

    setChip(el.condMutual, "Mutual Exclusion", info.coffman.mutual);
    setChip(el.condHold, "Hold & Wait", info.coffman.hold);
    setChip(el.condPreempt, "No Preemption", info.coffman.preempt);
    setChip(el.condCircular, "Circular Wait", info.coffman.circular);
  }

  function setChip(node, label, active) {
    node.textContent = active ? label : `${label}: Prevented`;
    node.className = active ? "cond-chip active" : "cond-chip prevented";
  }

  function renderMetrics() {
    const m = computeMetrics();
    el.metricTime.textContent = `${m.elapsedSec.toFixed(1)}s`;
    el.metricTicks.textContent = `${state.ticks} ticks`;
    el.metricMeals.textContent = String(m.totalMeals);
    el.metricThroughput.textContent = `${m.throughput.toFixed(2)} meals / 10s`;
    el.metricFairness.textContent = m.fairness.toFixed(2);
    el.metricAvgWait.textContent = `${m.avgWait.toFixed(1)}t`;
    el.metricMaxWait.textContent = `Max wait: ${m.maxWait}t`;
    el.metricEatingNow.textContent = `${m.eatingNow} eating now`;

    if (state.deadlocked) {
      el.metricStatus.textContent = "Deadlocked";
      el.metricStatus.className = "metric-value status-deadlocked";
      el.deadlockBanner.hidden = false;
      el.deadlockMessage.textContent = `All ${state.n} philosophers are holding one fork and waiting in a circular chain.`;
    } else if (state.running) {
      el.metricStatus.textContent = "Running";
      el.metricStatus.className = "metric-value status-running";
      el.deadlockBanner.hidden = true;
    } else {
      el.metricStatus.textContent = state.ticks > 0 ? "Paused" : "Ready";
      el.metricStatus.className = "metric-value status-safe";
      el.deadlockBanner.hidden = true;
    }
  }

  function renderTableSvg() {
    const svg = el.tableSvg;
    const cx = 300;
    const cy = 300;
    const tableR = 128;
    const plateR = 102;
    const forkR = 166;
    const philR = 224;
    const n = state.n;

    const parts = [];
    // Table surface
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${tableR}" fill="var(--bg-soft)" stroke="var(--border)" stroke-width="3"/>`);
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${tableR - 14}" fill="none" stroke="var(--border)" stroke-dasharray="5 5" opacity="0.7"/>`);

    // Center status text
    const centerColor = state.deadlocked ? "var(--state-deadlocked)" : "var(--text-muted)";
    const centerLabel = state.deadlocked ? "DEADLOCK" : state.algorithm.toUpperCase();
    parts.push(`<text x="${cx}" y="${cy - 4}" text-anchor="middle" fill="${centerColor}" font-size="14" font-weight="700" letter-spacing="1">${centerLabel}</text>`);
    parts.push(`<text x="${cx}" y="${cy + 16}" text-anchor="middle" fill="var(--text-muted)" font-size="11">N = ${n} &middot; Tick ${state.ticks}</text>`);

    // Waiting dashed edges (Resource Allocation / Wait-for)
    for (const p of state.philosophers) {
      if ((p.status === "hungry" || p.status === "deadlocked") && p.waitingForFork !== null) {
        const pAngle = (2 * Math.PI * p.id) / n - Math.PI / 2;
        const fAngle = (2 * Math.PI * (p.waitingForFork - 0.5)) / n - Math.PI / 2;
        const px = cx + Math.cos(pAngle) * (philR - 26);
        const py = cy + Math.sin(pAngle) * (philR - 26);
        const fx = cx + Math.cos(fAngle) * forkR;
        const fy = cy + Math.sin(fAngle) * forkR;
        const edgeColor = p.status === "deadlocked" ? "var(--state-deadlocked)" : "var(--state-hungry)";
        parts.push(`<line x1="${px}" y1="${py}" x2="${fx}" y2="${fy}" stroke="${edgeColor}" stroke-width="2" stroke-dasharray="5 4" opacity="0.85"/>`);
      }
    }

    // Forks positioned between adjacent philosophers
    for (const fork of state.forks) {
      const fAngle = (2 * Math.PI * (fork.id - 0.5)) / n - Math.PI / 2;
      const fx = cx + Math.cos(fAngle) * forkR;
      const fy = cy + Math.sin(fAngle) * forkR;
      const held = fork.owner !== null;
      const ownerPhil = held ? state.philosophers[fork.owner] : null;
      const forkColor = held
        ? ownerPhil.status === "eating"
          ? "var(--state-eating)"
          : ownerPhil.status === "deadlocked"
          ? "var(--state-deadlocked)"
          : "var(--state-hungry)"
        : "var(--fork-free)";

      const deg = (fAngle * 180) / Math.PI + 90;
      parts.push(`<g transform="translate(${fx.toFixed(1)}, ${fy.toFixed(1)}) rotate(${deg.toFixed(1)})">`);
      parts.push(`<line x1="0" y1="-22" x2="0" y2="20" stroke="${forkColor}" stroke-width="4" stroke-linecap="round"/>`);
      parts.push(`<circle cx="0" cy="-22" r="4" fill="${forkColor}"/>`);
      parts.push(`</g>`);

      // Fork label badge
      const lx = cx + Math.cos(fAngle) * (forkR + 22);
      const ly = cy + Math.sin(fAngle) * (forkR + 22);
      const labelTxt = held ? `F${fork.id}:${ownerPhil.name}` : `F${fork.id}`;
      parts.push(`<text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="middle" fill="${held ? forkColor : "var(--text-muted)"}" font-size="10.5" font-weight="600">${labelTxt}</text>`);
    }

    // Plates & Philosophers
    for (const p of state.philosophers) {
      const angle = (2 * Math.PI * p.id) / n - Math.PI / 2;
      const plx = cx + Math.cos(angle) * plateR;
      const ply = cy + Math.sin(angle) * plateR;
      const px = cx + Math.cos(angle) * philR;
      const py = cy + Math.sin(angle) * philR;
      const color = STATE_COLORS[p.status]();
      const selected = p.id === state.selectedPhil;

      // Plate
      parts.push(`<circle cx="${plx.toFixed(1)}" cy="${ply.toFixed(1)}" r="15" fill="var(--bg-card)" stroke="${p.status === "eating" ? "var(--state-eating)" : "var(--border)"}" stroke-width="2.5"/>`);
      if (p.status === "eating") {
        parts.push(`<circle cx="${plx.toFixed(1)}" cy="${ply.toFixed(1)}" r="6" fill="var(--state-eating)" opacity="0.85"/>`);
      }

      // Philosopher node
      parts.push(`<g class="phil-group" data-phil-id="${p.id}">`);
      if (selected) {
        parts.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="34" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-dasharray="4 3"/>`);
      }
      parts.push(`<circle class="phil-ring" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="27" fill="var(--bg-card)" stroke="${color}" stroke-width="4"/>`);
      parts.push(`<text x="${px.toFixed(1)}" y="${(py - 2).toFixed(1)}" text-anchor="middle" fill="var(--text)" font-size="13" font-weight="700">${p.name}</text>`);
      parts.push(`<text x="${px.toFixed(1)}" y="${(py + 13).toFixed(1)}" text-anchor="middle" fill="${color}" font-size="9.5" font-weight="600">${p.meals} meals</text>`);
      parts.push(`</g>`);
    }

    svg.innerHTML = parts.join("");

    svg.querySelectorAll(".phil-group").forEach((node) => {
      node.addEventListener("click", () => {
        state.selectedPhil = Number(node.getAttribute("data-phil-id"));
        renderInspector();
        renderTableSvg();
        renderStateTable();
      });
    });
  }

  function renderInspector() {
    const p = state.philosophers[state.selectedPhil];
    if (!p) return;
    el.inspName.textContent = p.name;
    el.inspState.textContent = capitalize(p.status);
    el.inspLeft.textContent = p.hasLeft ? `Held (F${p.leftFork})` : `Free/Other (F${p.leftFork})`;
    el.inspRight.textContent = p.hasRight ? `Held (F${p.rightFork})` : `Free/Other (F${p.rightFork})`;
    el.inspMeals.textContent = String(p.meals);
    el.inspWait.textContent = `${p.waitCurrent}t (max ${p.waitMax}t)`;
  }

  function renderStateTable() {
    const rows = state.philosophers.map((p) => {
      const risk =
        p.status === "deadlocked"
          ? "Critical"
          : p.waitCurrent >= 10
          ? "High"
          : p.waitCurrent >= 5
          ? "Medium"
          : "Low";
      const cls = p.id === state.selectedPhil ? "selected-row" : "";
      return `
        <tr class="${cls}" data-phil-id="${p.id}">
          <td><strong>${p.name}</strong></td>
          <td><span class="state-pill ${p.status}">${capitalize(p.status)}</span></td>
          <td>${p.hasLeft ? `Held F${p.leftFork}` : `F${p.leftFork}`}</td>
          <td>${p.hasRight ? `Held F${p.rightFork}` : `F${p.rightFork}`}</td>
          <td>${p.meals}</td>
          <td>${p.waitCurrent}t / ${p.waitMax}t</td>
          <td>${risk}</td>
        </tr>`;
    });
    el.stateTableBody.innerHTML = rows.join("");
    el.stateTableBody.querySelectorAll("tr").forEach((tr) => {
      tr.addEventListener("click", () => {
        state.selectedPhil = Number(tr.getAttribute("data-phil-id"));
        renderInspector();
        renderTableSvg();
        renderStateTable();
      });
    });
  }

  function renderLogs() {
    const filter = el.logFilter.value;
    const items = state.logs.filter((l) => filter === "all" || l.category === filter);
    el.eventLog.innerHTML = items
      .map(
        (l) =>
          `<div class="log-entry ${l.category}"><span class="log-time">[${l.time}]</span><span>${escapeHtml(
            l.text
          )}</span></div>`
      )
      .join("");
  }

  // Canvas helper for crisp HiDPI charts
  function prepCanvas(canvas) {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(240, Math.floor(rect.width));
    const h = Math.max(160, Math.floor(rect.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }

  function renderMealsChart() {
    const { ctx, w, h } = prepCanvas(el.mealsChart);
    const pad = { top: 20, right: 16, bottom: 28, left: 36 };
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;

    const textColor = getCssVar("--text-muted");
    const gridColor = getCssVar("--border");
    const barColor = getCssVar("--accent");
    const meanColor = getCssVar("--state-eating");

    const maxMeals = Math.max(4, ...state.philosophers.map((p) => p.meals));
    const mean = state.philosophers.reduce((s, p) => s + p.meals, 0) / state.n;

    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    ctx.font = "11px Inter, sans-serif";
    ctx.fillStyle = textColor;
    ctx.textAlign = "right";
    for (let i = 0; i <= 4; i++) {
      const y = pad.top + plotH - (plotH * i) / 4;
      const val = Math.round((maxMeals * i) / 4);
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
      ctx.fillText(String(val), pad.left - 8, y + 4);
    }

    const slot = plotW / state.n;
    const barW = Math.min(44, slot * 0.62);
    ctx.textAlign = "center";
    state.philosophers.forEach((p, idx) => {
      const bh = (p.meals / maxMeals) * plotH;
      const x = pad.left + idx * slot + (slot - barW) / 2;
      const y = pad.top + plotH - bh;
      ctx.fillStyle = p.status === "eating" ? meanColor : barColor;
      ctx.fillRect(x, y, barW, bh);
      ctx.fillStyle = textColor;
      ctx.fillText(p.name, x + barW / 2, h - 8);
      if (p.meals > 0) {
        ctx.fillStyle = getCssVar("--text");
        ctx.fillText(String(p.meals), x + barW / 2, Math.max(12, y - 5));
      }
    });

    // Mean line
    const meanY = pad.top + plotH - (mean / maxMeals) * plotH;
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = meanColor;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(pad.left, meanY);
    ctx.lineTo(w - pad.right, meanY);
    ctx.stroke();
    ctx.restore();
  }

  function renderStatesChart() {
    const { ctx, w, h } = prepCanvas(el.statesChart);
    const pad = { top: 14, right: 16, bottom: 20, left: 36 };
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;

    const rowH = plotH / state.n;
    const barH = Math.min(22, rowH * 0.62);
    const keys = ["thinking", "hungry", "eating", "deadlocked"];
    const textColor = getCssVar("--text-muted");

    ctx.font = "11px Inter, sans-serif";
    state.philosophers.forEach((p, idx) => {
      const total = keys.reduce((s, k) => s + p.timeInState[k], 0) || 1;
      const y = pad.top + idx * rowH + (rowH - barH) / 2;
      let curX = pad.left;

      ctx.fillStyle = textColor;
      ctx.textAlign = "right";
      ctx.fillText(p.name, pad.left - 8, y + barH * 0.72);

      for (const k of keys) {
        const segW = (p.timeInState[k] / total) * plotW;
        if (segW > 0.5) {
          ctx.fillStyle = STATE_COLORS[k]();
          ctx.fillRect(curX, y, segW, barH);
          curX += segW;
        }
      }
      ctx.strokeStyle = getCssVar("--border");
      ctx.strokeRect(pad.left, y, plotW, barH);
    });
  }

  function renderTimelineChart() {
    const { ctx, w, h } = prepCanvas(el.timelineChart);
    const pad = { top: 18, right: 20, bottom: 26, left: 42 };
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;

    const textColor = getCssVar("--text-muted");
    const gridColor = getCssVar("--border");
    const tpColor = getCssVar("--state-eating");
    const wtColor = getCssVar("--state-hungry");

    const maxTp = Math.max(10, ...state.history.map((d) => d.throughput));
    const maxWt = Math.max(10, ...state.history.map((d) => d.avgWait));
    const maxVal = Math.max(maxTp, maxWt);

    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    ctx.font = "11px Inter, sans-serif";
    ctx.fillStyle = textColor;
    ctx.textAlign = "right";
    for (let i = 0; i <= 4; i++) {
      const y = pad.top + plotH - (plotH * i) / 4;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
      ctx.fillText(((maxVal * i) / 4).toFixed(0), pad.left - 8, y + 4);
    }

    if (state.history.length < 2) {
      ctx.textAlign = "center";
      ctx.fillText("Press Play or Step to collect timeline data.", w / 2, h / 2);
      return;
    }

    const drawSeries = (getter, color) => {
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.2;
      state.history.forEach((pt, idx) => {
        const x = pad.left + (idx / (state.history.length - 1)) * plotW;
        const y = pad.top + plotH - (getter(pt) / maxVal) * plotH;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    };

    drawSeries((d) => d.throughput, tpColor);
    drawSeries((d) => d.avgWait, wtColor);

    ctx.fillStyle = textColor;
    ctx.textAlign = "left";
    ctx.fillText(`Tick ${state.history[0].tick}`, pad.left, h - 6);
    ctx.textAlign = "right";
    ctx.fillText(`Tick ${state.history[state.history.length - 1].tick}`, w - pad.right, h - 6);
  }

  function renderAll() {
    renderMetrics();
    renderTableSvg();
    renderInspector();
    renderStateTable();
    renderLogs();
    renderMealsChart();
    renderStatesChart();
    renderTimelineChart();
  }

  function exportCsv() {
    const header = "ID,Status,Meals,CurrentWait,MaxWait,TotalWait,ThinkingTicks,HungryTicks,EatingTicks,DeadlockedTicks";
    const rows = state.philosophers.map((p) =>
      [
        p.name,
        p.status,
        p.meals,
        p.waitCurrent,
        p.waitMax,
        p.waitTotal,
        p.timeInState.thinking,
        p.timeInState.hungry,
        p.timeInState.eating,
        p.timeInState.deadlocked,
      ].join(",")
    );
    const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dining-philosophers-${state.algorithm}-n${state.n}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function capitalize(s) {
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function escapeHtml(str) {
    return str.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }

  // Event bindings
  el.playPauseBtn.addEventListener("click", () => {
    if (state.running) stopLoop();
    else startLoop();
  });

  el.stepBtn.addEventListener("click", () => {
    stopLoop();
    stepSimulation();
  });

  el.resetBtn.addEventListener("click", initSimulation);
  el.bannerResetBtn.addEventListener("click", initSimulation);

  el.switchSafeBtn.addEventListener("click", () => {
    state.algorithm = "hierarchy";
    el.algorithmSelect.value = "hierarchy";
    initSimulation();
    startLoop();
  });

  el.forceDeadlockBtn.addEventListener("click", demonstrateDeadlock);

  el.algorithmSelect.addEventListener("change", (e) => {
    state.algorithm = e.target.value;
    initSimulation();
  });

  el.countRange.addEventListener("input", (e) => {
    state.n = Number(e.target.value);
    el.countValue.textContent = String(state.n);
    initSimulation();
  });

  el.speedRange.addEventListener("input", (e) => {
    state.speed = Number(e.target.value);
    el.speedValue.textContent = `${state.speed.toFixed(1)}×`;
    restartLoopIfRunning();
  });

  el.thinkRange.addEventListener("input", (e) => {
    state.avgThink = Number(e.target.value);
    el.thinkValue.textContent = `${state.avgThink} ticks`;
  });

  el.eatRange.addEventListener("input", (e) => {
    state.avgEat = Number(e.target.value);
    el.eatValue.textContent = `${state.avgEat} ticks`;
  });

  el.logFilter.addEventListener("change", renderLogs);
  el.clearLogBtn.addEventListener("click", () => {
    state.logs = [];
    renderLogs();
  });

  el.exportCsvBtn.addEventListener("click", exportCsv);

  el.themeToggleBtn.addEventListener("click", () => {
    const html = document.documentElement;
    const next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
    html.setAttribute("data-theme", next);
    el.themeIcon.textContent = next === "dark" ? "☀️" : "🌙";
    renderAll();
  });

  window.addEventListener("resize", () => {
    renderMealsChart();
    renderStatesChart();
    renderTimelineChart();
  });

  // Boot
  initSimulation();
})();
