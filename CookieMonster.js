const OCULUS_COOKIE_URL = "https://www.oculus.com";
const OCULUS_COOKIE_NAME = "oc_ac_at";
const OCULUS_LOGIN_URL = "https://secure.oculus.com/";
const META_AUTH_COOKIE_URL = "https://auth.meta.com/";
const IGNORED_META_COOKIES = new Set(["locale", "meta_csrf"]);
const LOGIN_FOREGROUND_DELAY_MS = 4000;
const SILENT_LOGIN_TIMEOUT_MS = 6000;
const LOGIN_TIMEOUT_MS = 180000;

let pendingLogin = null;
let silentLoginAttempted = false;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message == "Me want cookie!") {
    getCookies(OCULUS_COOKIE_URL, OCULUS_COOKIE_NAME, sendResponse);
    return true;
  }

  if (message && message.message === "loginToOculus") {
    startBackgroundLogin({
      forceRefresh: Boolean(message.forceRefresh),
      silent: Boolean(message.silent),
      openerTabId: sender?.tab?.id ?? null,
    })
      .then((token) => sendResponse({ token }))
      .catch((error) => {
        console.error("Background login failed:", error);
        sendResponse({ token: null });
      });
    return true;
  }
});

function getCookies(domain, name, callback) {
  chrome.cookies.get({ url: domain, name: name }, function (cookie) {
    callback(cookie ? cookie.value : null);
  });
}

function getCookieAsync(domain, name) {
  return new Promise((resolve) => {
    getCookies(domain, name, resolve);
  });
}

function hasMetaAuthCookies() {
  return new Promise((resolve) => {
    chrome.cookies.getAll({ url: META_AUTH_COOKIE_URL }, (cookies) => {
      if (chrome.runtime.lastError || !Array.isArray(cookies)) {
        resolve(false);
        return;
      }
      resolve(cookies.some((c) => !IGNORED_META_COOKIES.has(c.name)));
    });
  });
}

function startBackgroundLogin({
  forceRefresh = false,
  silent = false,
  openerTabId = null,
}) {
  if (pendingLogin) {
    if (!silent && pendingLogin.upgradeToInteractive) {
      pendingLogin.upgradeToInteractive(openerTabId);
    }
    return pendingLogin.promise;
  }

  const controller = { upgradeToInteractive: null };
  const promise = runBackgroundLogin({
    forceRefresh,
    silent,
    openerTabId,
    controller,
  }).finally(() => {
    pendingLogin = null;
  });

  pendingLogin = { promise, upgradeToInteractive: (id) => controller.upgradeToInteractive?.(id) };
  return promise;
}

async function runBackgroundLogin({
  forceRefresh,
  silent,
  openerTabId,
  controller,
}) {
  const existingToken = await getCookieAsync(
    OCULUS_COOKIE_URL,
    OCULUS_COOKIE_NAME,
  );
  if (existingToken && !forceRefresh) {
    return existingToken;
  }

  if (silent) {
    if (silentLoginAttempted) {
      return null;
    }
    if (!(await hasMetaAuthCookies())) {
      silentLoginAttempted = true;
      return null;
    }
  }

  return new Promise((resolve) => {
    let authTabId = null;
    let settled = false;
    let isSilent = silent;
    let activeOpenerTabId = openerTabId;
    let broughtToFront = false;
    let foregroundTimer = null;
    let timeoutTimer = null;

    const finish = (token, { closeTab = true } = {}) => {
      if (settled) return;
      settled = true;

      clearTimeout(foregroundTimer);
      clearTimeout(timeoutTimer);
      chrome.cookies.onChanged.removeListener(onCookieChanged);
      chrome.tabs.onRemoved.removeListener(onTabRemoved);
      chrome.tabs.onUpdated.removeListener(onTabUpdated);

      if (token) {
        silentLoginAttempted = false;
      } else if (isSilent) {
        silentLoginAttempted = true;
      }

      if (closeTab && authTabId != null) {
        chrome.tabs.remove(authTabId, () => {
          void chrome.runtime.lastError;
        });
      }

      if (broughtToFront && token && activeOpenerTabId != null) {
        chrome.tabs.update(activeOpenerTabId, { active: true }, () => {
          void chrome.runtime.lastError;
        });
      }

      resolve(token || null);
    };

    const scheduleTimers = () => {
      clearTimeout(foregroundTimer);
      clearTimeout(timeoutTimer);

      if (isSilent) {
        timeoutTimer = setTimeout(() => {
          finish(null, { closeTab: true });
        }, SILENT_LOGIN_TIMEOUT_MS);
      } else {
        foregroundTimer = setTimeout(() => {
          if (settled || authTabId == null) return;
          broughtToFront = true;
          chrome.tabs.update(authTabId, { active: true }, () => {
            void chrome.runtime.lastError;
          });
        }, LOGIN_FOREGROUND_DELAY_MS);

        timeoutTimer = setTimeout(() => {
          finish(null, { closeTab: false });
        }, LOGIN_TIMEOUT_MS);
      }
    };

    controller.upgradeToInteractive = (newOpenerTabId) => {
      if (settled || !isSilent) return;
      isSilent = false;
      if (newOpenerTabId != null) activeOpenerTabId = newOpenerTabId;
      scheduleTimers();
    };

    const isAcceptedToken = (value) => {
      if (!value) return false;
      if (forceRefresh && existingToken && value === existingToken) {
        return false;
      }
      return true;
    };

    const onCookieChanged = (changeInfo) => {
      const cookie = changeInfo.cookie;
      if (
        changeInfo.removed ||
        cookie.name !== OCULUS_COOKIE_NAME ||
        !cookie.domain.endsWith("oculus.com")
      ) {
        return;
      }
      if (isAcceptedToken(cookie.value)) {
        finish(cookie.value);
      }
    };

    const onTabUpdated = (tabId, changeInfo, tab) => {
      if (tabId !== authTabId || changeInfo.status !== "complete") return;
      if (tab?.url && tab.url.startsWith(OCULUS_LOGIN_URL)) {
        getCookieAsync(OCULUS_COOKIE_URL, OCULUS_COOKIE_NAME).then((token) => {
          if (token) {
            finish(token);
          }
        });
      }
    };

    const onTabRemoved = (tabId) => {
      if (tabId !== authTabId) return;
      getCookieAsync(OCULUS_COOKIE_URL, OCULUS_COOKIE_NAME).then((token) => {
        finish(isAcceptedToken(token) ? token : null, { closeTab: false });
      });
    };

    scheduleTimers();

    chrome.cookies.onChanged.addListener(onCookieChanged);
    chrome.tabs.onRemoved.addListener(onTabRemoved);
    chrome.tabs.onUpdated.addListener(onTabUpdated);

    chrome.tabs.create({ url: OCULUS_LOGIN_URL, active: false }, (tab) => {
      if (chrome.runtime.lastError || !tab) {
        finish(null, { closeTab: false });
        return;
      }
      authTabId = tab.id;
      if (settled) {
        chrome.tabs.remove(authTabId, () => {
          void chrome.runtime.lastError;
        });
      }
    });
  });
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url) {
    chrome.tabs.sendMessage(
      tabId,
      {
        message: "urlChanged",
        url: changeInfo.url,
      },
      (response) => {
        if (chrome.runtime.lastError) {
          console.warn(
            "Could not send message to content script:",
            chrome.runtime.lastError.message,
          );
        } else {
          console.log("Message sent successfully:", response);
        }
      },
    );
  }
});
