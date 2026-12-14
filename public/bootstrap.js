      try {
        const saved = localStorage.getItem("yaqoob-theme");
        if (saved === "dark") {
          document.documentElement.classList.add("dark");
          document.documentElement.setAttribute("data-theme", "dark");
        } else {
          document.documentElement.setAttribute("data-theme", "light");
        }
      } catch {
        // Default to the light theme when browser storage is unavailable.
      }
      try {
        if (
          document.documentElement.dataset.languageUr === "true" &&
          localStorage.getItem("shop-pro:ui-lang") === "ur"
        ) {
          document.documentElement.lang = "ur";
          document.documentElement.dir = "rtl";
        }
      } catch {
        // English remains the default when browser storage is unavailable.
      }
      if ("serviceWorker" in navigator) {
        window.addEventListener("load", () => {
          navigator.serviceWorker.register("/sw.js").catch(console.error);
        });
      }
