(() => {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const isFinePointer = window.matchMedia("(pointer: fine)").matches;

  // 1. Scroll Progress & Section Tracking
  const scrollProgress = document.getElementById("scrollProgress");
  const sections = Array.from(document.querySelectorAll("main > section[data-section-title]"));
  const navLinks = Array.from(document.querySelectorAll(".main-nav a"));
  const dockStatus = document.getElementById("dockStatus");
  let currentSectionIndex = 0;

  window.addEventListener(
    "scroll",
    () => {
      const doc = document.documentElement;
      const max = doc.scrollHeight - doc.clientHeight;
      const pct = max > 0 ? (window.scrollY / max) * 100 : 0;
      if (scrollProgress) scrollProgress.style.width = `${pct.toFixed(1)}%`;
    },
    { passive: true }
  );

  if (sections.length && typeof IntersectionObserver !== "undefined") {
    const secObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const idx = sections.indexOf(entry.target);
            if (idx !== -1) {
              currentSectionIndex = idx;
              if (dockStatus) dockStatus.textContent = entry.target.dataset.sectionTitle;
              const id = entry.target.id;
              navLinks.forEach((link) => {
                link.classList.toggle("is-current", link.getAttribute("href") === `#${id}`);
              });
            }
          }
        });
      },
      { rootMargin: "-38% 0px -48% 0px" }
    );
    sections.forEach((s) => secObserver.observe(s));
  }

  // 2. Mobile Drawer
  const burgerBtn = document.getElementById("burgerBtn");
  const mobileDrawer = document.getElementById("mobileDrawer");

  burgerBtn?.addEventListener("click", () => {
    const isOpen = !mobileDrawer.hidden;
    mobileDrawer.hidden = isOpen;
    burgerBtn.setAttribute("aria-expanded", String(!isOpen));
  });

  mobileDrawer?.querySelectorAll("a, button").forEach((el) => {
    el.addEventListener("click", () => {
      mobileDrawer.hidden = true;
      burgerBtn?.setAttribute("aria-expanded", "false");
    });
  });

  // 3. Interactive Whiteboard / Defense Mode & Fullscreen
  const boardModeBtn = document.getElementById("boardModeBtn");
  const mobileBoardBtn = document.getElementById("mobileBoardBtn");
  const defenseDock = document.getElementById("defenseDock");
  const dockPrevBtn = document.getElementById("dockPrevBtn");
  const dockNextBtn = document.getElementById("dockNextBtn");
  const fullscreenBtn = document.getElementById("fullscreenBtn");

  function setBoardMode(enabled) {
    document.body.classList.toggle("board-mode", enabled);
    if (boardModeBtn) boardModeBtn.setAttribute("aria-pressed", String(enabled));
    if (defenseDock) defenseDock.hidden = !enabled;
  }

  boardModeBtn?.addEventListener("click", () => {
    const active = document.body.classList.contains("board-mode");
    setBoardMode(!active);
  });

  mobileBoardBtn?.addEventListener("click", () => {
    const active = document.body.classList.contains("board-mode");
    setBoardMode(!active);
  });

  function jumpToSection(index) {
    const clamped = Math.max(0, Math.min(sections.length - 1, index));
    sections[clamped]?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
  }

  dockPrevBtn?.addEventListener("click", () => jumpToSection(currentSectionIndex - 1));
  dockNextBtn?.addEventListener("click", () => jumpToSection(currentSectionIndex + 1));

  fullscreenBtn?.addEventListener("click", () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  // 4. GSAP + ScrollTrigger Motion Choreography
  if (typeof gsap !== "undefined" && !reducedMotion) {
    if (typeof ScrollTrigger !== "undefined") {
      gsap.registerPlugin(ScrollTrigger);
    }

    gsap.from(".gsap-hero", {
      y: 28,
      opacity: 0,
      duration: 0.85,
      stagger: 0.1,
      ease: "power3.out",
      clearProps: "transform",
    });

    if (typeof ScrollTrigger !== "undefined") {
      document.querySelectorAll(".reveal-up").forEach((el) => {
        gsap.from(el, {
          y: 34,
          opacity: 0,
          duration: 0.78,
          ease: "power3.out",
          clearProps: "transform",
          scrollTrigger: {
            trigger: el,
            start: "top 86%",
            once: true,
          },
        });
      });

      // Scroll-linked subtle 3D model rotation in Hero
      ScrollTrigger.create({
        trigger: "#sec-intro",
        start: "top top",
        end: "bottom top",
        scrub: true,
        onUpdate: (self) => {
          const grp = window.Atelier3D?.getActiveGroup?.();
          if (grp) grp.rotation.y = self.progress * Math.PI * 0.65;
        },
      });

      // Count-up KPIs
      document.querySelectorAll(".count-up").forEach((el) => {
        const target = Number(el.dataset.target || 0);
        const suffix = el.dataset.suffix || "";
        const obj = { val: 0 };
        ScrollTrigger.create({
          trigger: el,
          start: "top 88%",
          once: true,
          onEnter: () => {
            gsap.to(obj, {
              val: target,
              duration: 1.15,
              ease: "power2.out",
              onUpdate: () => {
                el.textContent = `${Math.round(obj.val).toLocaleString("ru-RU")}${suffix}`;
              },
            });
          },
        });
      });
    }
  }

  // Desktop-only magnetic buttons & 3D tilt photo cards
  if (isFinePointer && !reducedMotion) {
    document.querySelectorAll(".magnetic-btn").forEach((btn) => {
      btn.addEventListener("mousemove", (e) => {
        const r = btn.getBoundingClientRect();
        const dx = (e.clientX - (r.left + r.width / 2)) * 0.16;
        const dy = (e.clientY - (r.top + r.height / 2)) * 0.16;
        btn.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
      });
      btn.addEventListener("mouseleave", () => {
        btn.style.transform = "";
      });
    });

    document.querySelectorAll(".tilt-card").forEach((card) => {
      card.addEventListener("mousemove", (e) => {
        const r = card.getBoundingClientRect();
        const rx = ((e.clientY - r.top) / r.height - 0.5) * -8;
        const ry = ((e.clientX - r.left) / r.width - 0.5) * 8;
        card.style.transform = `perspective(900px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
      });
      card.addEventListener("mouseleave", () => {
        card.style.transform = "";
      });
    });
  }

  // 5. Collection Filter
  const filterBtns = document.querySelectorAll(".filter-btn");
  const productCards = document.querySelectorAll(".product-card");

  filterBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      filterBtns.forEach((b) => b.classList.remove("is-active"));
      btn.classList.add("is-active");
      const filter = btn.dataset.filter;
      productCards.forEach((card) => {
        card.hidden = !(filter === "all" || card.dataset.category === filter);
      });
    });
  });

  // 6. Format Currency & Live QR Drawing
  const formatPrice = (num) => `${Math.round(num).toLocaleString("ru-RU")} ₸`;

  const builderQrCanvas = document.getElementById("builderQrCanvas");
  const qrGreetingInput = document.getElementById("qrGreetingInput");
  const qrTagText = document.getElementById("qrTagText");

  function drawBuilderQr(text) {
    if (!builderQrCanvas) return;
    const ctx = builderQrCanvas.getContext("2d");
    const w = builderQrCanvas.width;
    const h = builderQrCanvas.height;
    ctx.fillStyle = "#faf6f0";
    ctx.fillRect(0, 0, w, h);

    const grid = 11;
    const cell = Math.floor((w - 8) / grid);
    const pad = Math.floor((w - grid * cell) / 2);
    let seed = 17;
    for (let i = 0; i < text.length; i++) {
      seed = (seed * 33 + text.charCodeAt(i)) % 999983;
    }

    ctx.fillStyle = "#181412";
    for (let r = 0; r < grid; r++) {
      for (let c = 0; c < grid; c++) {
        const finder =
          (r < 3 && c < 3) ||
          (r < 3 && c >= grid - 3) ||
          (r >= grid - 3 && c < 3);
        const on = finder || ((seed + r * 19 + c * 29) % 5 > 1);
        if (on) ctx.fillRect(pad + c * cell, pad + r * cell, cell - 1, cell - 1);
      }
    }
  }

  qrGreetingInput?.addEventListener("input", () => {
    const val = qrGreetingInput.value.trim() || "Видеопоздравление";
    drawBuilderQr(val);
    if (qrTagText) qrTagText.textContent = val;
    window.Atelier3D?.updateQrText?.(val);
  });
  drawBuilderQr(qrGreetingInput?.value || "Видеопоздравление");
  if (qrGreetingInput?.value) window.Atelier3D?.updateQrText?.(qrGreetingInput.value.trim());

  // 7. Interactive Gift Builder
  const builderState = {
    baseName: "Корпусные десерты Entremet",
    basePrice: 18900,
    img: "assets/entremet.jpg",
    sizeName: "M • Классика",
    sizeMult: 1,
    wrapName: "Матовый чёрный крафт",
    wrapExtra: 0,
  };

  const builderImg = document.getElementById("builderImg");
  const builderTitle = document.getElementById("builderTitle");
  const builderSummary = document.getElementById("builderSummary");
  const builderPrice = document.getElementById("builderPrice");
  const builderOrderBtn = document.getElementById("builderOrderBtn");
  const builderCheckboxes = document.querySelectorAll(".check-tile-cream input[type='checkbox']");

  function renderBuilder() {
    let extrasTotal = 0;
    const extrasNames = [];
    builderCheckboxes.forEach((cb) => {
      if (cb.checked) {
        extrasTotal += Number(cb.dataset.extra || 0);
        extrasNames.push(cb.value);
      }
    });

    const total = builderState.basePrice * builderState.sizeMult + builderState.wrapExtra + extrasTotal;
    if (builderImg) builderImg.src = builderState.img;
    if (builderTitle) builderTitle.textContent = builderState.baseName;
    if (builderSummary) {
      builderSummary.textContent =
        `Размер: ${builderState.sizeName} • Упаковка: ${builderState.wrapName}` +
        (extrasNames.length ? ` • Дополнительно: ${extrasNames.join(", ")}` : "");
    }
    if (builderPrice) builderPrice.textContent = formatPrice(total);

    const qrMsg = qrGreetingInput?.value.trim();
    return {
      summary:
        `${builderState.baseName} (${builderState.sizeName}, ${builderState.wrapName}) — ${formatPrice(total)}` +
        (qrMsg ? ` | QR-поздравление: «${qrMsg}»` : ""),
    };
  }

  document.querySelectorAll(".option-pills").forEach((group) => {
    const groupType = group.dataset.group;
    group.querySelectorAll(".pill-cream").forEach((pill) => {
      pill.addEventListener("click", () => {
        group.querySelectorAll(".pill-cream").forEach((p) => p.classList.remove("is-active"));
        pill.classList.add("is-active");

        if (groupType === "base") {
          builderState.baseName = pill.dataset.value;
          builderState.basePrice = Number(pill.dataset.add);
          builderState.img = pill.dataset.img;
          if (pill.dataset.model) window.Atelier3D?.setModel?.(pill.dataset.model);
        } else if (groupType === "size") {
          builderState.sizeName = pill.dataset.value;
          builderState.sizeMult = Number(pill.dataset.mult);
        } else if (groupType === "wrap") {
          builderState.wrapName = pill.dataset.value;
          builderState.wrapExtra = Number(pill.dataset.extra);
        }
        renderBuilder();
      });
    });
  });

  builderCheckboxes.forEach((cb) => cb.addEventListener("change", renderBuilder));
  renderBuilder();

  // 8. Interactive Profit Calculator (Finance Section)
  const ordersRange = document.getElementById("ordersRange");
  const calcOrdersLabel = document.getElementById("calcOrdersLabel");
  const calcRevenue = document.getElementById("calcRevenue");
  const calcProfit = document.getElementById("calcProfit");

  function updateFinanceCalc() {
    const orders = Number(ordersRange?.value || 15);
    if (calcOrdersLabel) calcOrdersLabel.textContent = `${orders} заказов / мес`;
    if (calcRevenue) calcRevenue.textContent = formatPrice(orders * 15000);
    if (calcProfit) calcProfit.textContent = formatPrice(orders * 6000);
  }

  ordersRange?.addEventListener("input", updateFinanceCalc);
  updateFinanceCalc();

  // 9. Order Modal & Cart Counter
  const orderModal = document.getElementById("orderModal");
  const closeModalBtn = document.getElementById("closeModalBtn");
  const orderForm = document.getElementById("orderForm");
  const orderFormView = document.getElementById("orderFormView");
  const orderSuccessView = document.getElementById("orderSuccessView");
  const resetModalBtn = document.getElementById("resetModalBtn");
  const modalSummaryBox = document.getElementById("modalSummaryBox");
  const cartCount = document.getElementById("cartCount");

  let selectedCount = 0;

  function openOrderModal(summaryText) {
    if (modalSummaryBox) modalSummaryBox.textContent = summaryText;
    if (orderFormView) orderFormView.hidden = false;
    if (orderSuccessView) orderSuccessView.hidden = true;
    if (orderModal) orderModal.hidden = false;
  }

  function closeOrderModal() {
    if (orderModal) orderModal.hidden = true;
  }

  document.querySelectorAll(".select-product").forEach((btn) => {
    btn.addEventListener("click", () => {
      const card = btn.closest(".product-card");
      const name = card?.dataset.name || "Композиция Atelier Flora";
      const price = Number(card?.dataset.price || 15000);
      selectedCount += 1;
      if (cartCount) {
        cartCount.hidden = false;
        cartCount.textContent = String(selectedCount);
      }
      openOrderModal(`${name} — ${formatPrice(price)}`);
    });
  });

  builderOrderBtn?.addEventListener("click", () => {
    const { summary } = renderBuilder();
    openOrderModal(summary);
  });

  document.querySelectorAll("[data-open-order]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const { summary } = renderBuilder();
      openOrderModal(summary);
    });
  });

  closeModalBtn?.addEventListener("click", closeOrderModal);
  resetModalBtn?.addEventListener("click", closeOrderModal);

  orderModal?.addEventListener("click", (e) => {
    if (e.target === orderModal) closeOrderModal();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && orderModal && !orderModal.hidden) {
      closeOrderModal();
      return;
    }
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (document.body.classList.contains("board-mode")) {
      if (e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        jumpToSection(currentSectionIndex + 1);
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        jumpToSection(currentSectionIndex - 1);
      }
    }
  });

  orderForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    if (orderFormView) orderFormView.hidden = true;
    if (orderSuccessView) orderSuccessView.hidden = false;
    orderForm.reset();
  });
})();
