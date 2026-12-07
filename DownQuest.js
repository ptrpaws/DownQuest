const oculusStoreAccessToken = "OC|752908224809889|";
let accessToken = "";
let hasValidUserToken = false;
let silentLoginPromise = null;
let applicationID = null;
let appPlatform = null;
let latestSupportedBinary = null;
let dlcs = [];
let channelDataCache = null;
let dlcDataCache = null;
let versionDataCache = {};
let binaryAssetsCache = {};
let dlcFileNameMapCache = null;
let versionDlcCache = {};
let currentUrl = "";

let isDragging = false;
let draggedElement = null;
let offsetX, offsetY;
let didDragOccur = false;

document.addEventListener("DOMContentLoaded", () => {
  handleURLChange(window.location.href);
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.message === "urlChanged") {
    console.log("New URL:", request.url);
    handleURLChange(request.url);
  }
});

function handleURLChange(newUrl) {
  if (newUrl !== currentUrl) {
    currentUrl = newUrl;
    appPlatform = null;
    latestSupportedBinary = null;
    channelDataCache = null;
    dlcDataCache = null;
    versionDataCache = {};
    binaryAssetsCache = {};
    dlcFileNameMapCache = null;
    versionDlcCache = {};
    clearExistingButtons();
  }

  if (document.querySelector('.downquest-button-container')) {
      return;
  }

  const pathSegments = getPathSegments();
  if (!shouldShowButtons(pathSegments)) return;

  createFloatingButtons();

  applicationID = determineApplicationID(pathSegments);
  if (applicationID) {
    preloadAppData(applicationID);
  }
}

async function preloadAppData(targetAppId) {
  if (!(await getUserAccessToken())) {
    silentLoginPromise = requestOculusLogin({ silent: true }).finally(() => {
      silentLoginPromise = null;
    });
    await silentLoginPromise;
  }
  if (applicationID !== targetAppId) return;
  if (!dlcDataCache) fetchDLCData();
  if (!channelDataCache) fetchChannelData();
}

function getPathSegments() {
  const path = window.location.pathname;
  const cleanedPath = path.endsWith('/') ? path.slice(0, -1) : path;
  const segments = cleanedPath.split("/").filter(Boolean);

  if (segments.length > 0 && segments[0].match(/^([a-z]{2}(-[a-z]{2})?)$/i)) {
    segments.shift();
  }
  return segments;
}

function shouldShowButtons(pathSegments) {
  if (pathSegments.length === 0 || pathSegments[0] !== "experiences") {
    return false;
  }

  if (pathSegments.length < 2) {
      return false;
  }

  const secondSegment = pathSegments[1];

  if (secondSegment === "pcvr") {
    if (pathSegments.length < 4) return false;
    const thirdSegment = pathSegments[2];
    if (["view", "section", "search"].includes(thirdSegment)) return false;
  } else {
    if (pathSegments.length < 3) return false;
    if (["view", "section", "search"].includes(secondSegment)) return false;
  }
  return determineApplicationID(pathSegments) !== null;
}

function determineApplicationID(pathSegments) {
  let candidate = null;
  if (pathSegments.length > 1 && pathSegments[1] === "pcvr") {
    if (pathSegments.length >= 4) {
      candidate = pathSegments[3];
    }
  } else {
    if (pathSegments.length >= 3) {
      candidate = pathSegments[2];
    }
  }
  return candidate && /^\d+$/.test(candidate) ? candidate : null;
}

function clearExistingButtons() {
  document.querySelectorAll(".downquest-button-container")
    .forEach((container) => container.remove());
}

function createFloatingButtons() {
  if (!document.body) return;

  const container = document.createElement("div");
  container.className = "downquest-button-container";
  container.addEventListener("mousedown", startDrag);

  const buttonsConfig = [
    {
      text: "DLC",
      clickHandler: handleDLCButtonClick,
      modalTitle: "DLC Downloads",
      contentFunction: displayDLCs,
    },
    {
      text: "Downgrade",
      clickHandler: handleDowngradeButtonClick,
      modalTitle: "App Downgrade Options",
      contentFunction: displayDowngradeOptions,
    },
  ];

  buttonsConfig.forEach(
    ({ text, clickHandler, modalTitle, contentFunction }) => {
      const button = document.createElement("button");
      button.className = "custom-button custom-floating-button";
      button.innerText = text;

      button.addEventListener("click", async () => {
        if (didDragOccur) {
          return;
        }
        await clickHandler();
        showModal(modalTitle, contentFunction, true);
      });
      container.appendChild(button);
    }
  );

  document.body.appendChild(container);
}

async function handleDLCButtonClick() {
  if (silentLoginPromise) await silentLoginPromise;
  if (!hasValidUserToken && (await getUserAccessToken())) {
    channelDataCache = null;
    dlcDataCache = null;
    versionDataCache = {};
    binaryAssetsCache = {};
    dlcFileNameMapCache = null;
    versionDlcCache = {};
  }
  await Promise.all([
    !dlcDataCache ? fetchDLCData() : Promise.resolve(),
    !channelDataCache ? fetchChannelData() : Promise.resolve(),
  ]);
}

async function handleDowngradeButtonClick() {
  if (silentLoginPromise) await silentLoginPromise;
  if (!hasValidUserToken && (await getUserAccessToken())) {
    channelDataCache = null;
    dlcDataCache = null;
    versionDataCache = {};
    binaryAssetsCache = {};
    dlcFileNameMapCache = null;
    versionDlcCache = {};
  }
  await Promise.all([
    !channelDataCache ? fetchChannelData() : Promise.resolve(),
    !dlcDataCache ? fetchDLCData() : Promise.resolve(),
  ]);
}

function getUserAccessToken() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage("Me want cookie!", (response) => {
      if (chrome.runtime.lastError) {
        resolve(null);
        return;
      }
      resolve(response || null);
    });
  });
}

function requestOculusLogin({ forceRefresh = false, silent = false } = {}) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { message: "loginToOculus", forceRefresh, silent },
      (response) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(response?.token || null);
      },
    );
  });
}

function hasDownloadsPermission() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ message: "hasDownloadsPermission" }, (res) => {
      if (chrome.runtime.lastError) {
        resolve(false);
        return;
      }
      resolve(Boolean(res?.granted));
    });
  });
}

function requestDownloadsPermission() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { message: "requestDownloadsPermission" },
      (res) => {
        if (chrome.runtime.lastError) {
          resolve(false);
          return;
        }
        resolve(Boolean(res?.granted));
      },
    );
  });
}

function downloadFilesViaAPI(files) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      {
        message: "downloadFiles",
        files: files.map((file) => ({
          url: file.url,
          filename: file.filename || null,
        })),
      },
      (res) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, started: 0, failed: files.length });
          return;
        }
        resolve(res || { ok: false, started: 0, failed: files.length });
      },
    );
  });
}

async function ensureAccessToken({ forceRefresh = false } = {}) {
  let token = forceRefresh ? null : await getUserAccessToken();
  if (token) return token;

  let closeAuthModal = null;
  showModal(
    "Logging in...",
    (header, _content, closeModal) => {
      closeAuthModal = closeModal;
      header.textContent =
        "Checking your Oculus login in the background. If a login tab opens, sign in and it will close automatically.";
    },
    true,
  );

  token = await requestOculusLogin({ forceRefresh, silent: false });
  if (closeAuthModal) closeAuthModal();
  if (token) {
    hasValidUserToken = true;
  }
  return token;
}

async function sendGraphQLWithFallback({ variables, doc_id }) {
  const userToken = await getUserAccessToken();
  if (userToken) {
    try {
      const requestData = buildGraphQLRequestData({
        access_token: userToken,
        variables,
        doc_id,
      });
      const response = await sendGraphQLRequest(requestData, {
        silentAuthError: true,
      });
      if (response && !response.errors) {
        hasValidUserToken = true;
        return response;
      }
    } catch (error) {
      console.info("User token failed, falling back to public store token.");
    }
  }

  hasValidUserToken = false;
  const fallbackData = buildGraphQLRequestData({
    access_token: oculusStoreAccessToken,
    variables,
    doc_id,
  });
  return sendGraphQLRequest(fallbackData);
}

async function fetchChannelData() {
  if (channelDataCache) return channelDataCache;

  try {
    const response = await sendGraphQLWithFallback({
      variables: JSON.stringify({ applicationID }),
      doc_id: "3828663700542720",
    });
    const appNode = response?.data?.node;
    appPlatform = appNode?.platform || null;
    const nodes = appNode?.release_channels?.nodes || [];
    const primaryChannel =
      nodes.find((node) => node.channel_name === "LIVE") || nodes[0];
    const latestBin = primaryChannel?.latest_supported_binary;
    if (latestBin && latestBin.id) {
      latestSupportedBinary = {
        id: latestBin.id,
        version: latestBin.version || "",
        versionCode: latestBin.version_code ?? null,
      };
    }
    channelDataCache = nodes.map((node) => ({
      id: node.id,
      name: node.channel_name,
    }));

    await Promise.all(
      channelDataCache.map((channel) => fetchVersions(channel.id)),
    );

    return channelDataCache;
  } catch (error) {
    console.error("Failed to fetch channel data:", error);
    return [];
  }
}

async function fetchDLCData() {
  if (!applicationID) {
      dlcs = [];
      dlcDataCache = [];
      return;
  }
  if (dlcDataCache) {
    dlcs = dlcDataCache;
    return;
  }

  try {
    const response = await sendGraphQLWithFallback({
      variables: JSON.stringify({
        id: applicationID,
        first: 10000,
      }),
      doc_id: "3853229151363174",
    });
    const iapItemsContainer = response?.data?.node?.latest_supported_binary?.firstIapItems;

    if (!iapItemsContainer || !Array.isArray(iapItemsContainer.edges)) {
      dlcs = [];
      dlcDataCache = [];
      console.info("No DLC data found or DLC structure is empty for this application.");
      return;
    }

    dlcs = iapItemsContainer.edges.map(
      (edge) => {
        const node = edge.node;
        const owned = Boolean(node.is_viewer_entitled);
        if (node.latest_supported_asset_file) {
          return [
            "asset",
            node.id,
            node.display_name,
            node.latest_supported_asset_file.id,
            owned,
          ];
        } else if (node.bundle_items) {
          const bundle = node.bundle_items.edges.map((bundleEdge) => bundleEdge.node.id);
          return ["bundle", node.id, node.display_name, bundle, owned];
        } else {
          return [null, node.id, node.display_name, null, owned];
        }
      },
    );
    dlcDataCache = dlcs;
  } catch (error) {
    console.error("Failed to fetch DLC data due to an unexpected error:", error);
    dlcs = [];
    dlcDataCache = [];
  }
}

function buildGraphQLRequestData({ access_token, variables, doc_id }) {
  return `access_token=${access_token}&variables=${variables}&doc_id=${doc_id}`;
}

function createLoginNotice(suffixText, onLoginSuccess) {
  const notice = document.createElement("div");
  notice.className = "no-dlc-message";
  notice.appendChild(document.createTextNode("Not logged into "));
  const link = document.createElement("a");
  link.className = "custom-link";
  link.href = "https://secure.oculus.com";
  link.target = "_blank";
  link.textContent = "secure.oculus.com";
  notice.appendChild(link);
  notice.appendChild(document.createTextNode(suffixText + " "));

  const loginLink = document.createElement("a");
  loginLink.className = "custom-link";
  loginLink.href = "#";
  loginLink.textContent = "Log in";
  let isLoggingIn = false;
  loginLink.addEventListener("click", async (e) => {
    e.preventDefault();
    if (isLoggingIn) return;
    isLoggingIn = true;
    loginLink.textContent = "Logging in...";
    const token = await requestOculusLogin();
    isLoggingIn = false;
    if (token) {
      hasValidUserToken = true;
      channelDataCache = null;
      dlcDataCache = null;
      versionDataCache = {};
      binaryAssetsCache = {};
      dlcFileNameMapCache = null;
      versionDlcCache = {};
      if (onLoginSuccess) onLoginSuccess();
    } else {
      loginLink.textContent = "Log in";
    }
  });
  notice.appendChild(loginLink);
  return notice;
}

function collectVersionOptions() {
  const options = [];
  const seenIds = new Set();

  if (latestSupportedBinary?.id) {
    seenIds.add(String(latestSupportedBinary.id));
    const latestLabel = latestSupportedBinary.version
      ? `Latest (${latestSupportedBinary.version})`
      : "Latest version";
    options.push({
      label: latestLabel,
      version: latestSupportedBinary,
    });
  } else {
    options.push({ label: "Latest version", version: null });
  }

  (channelDataCache || []).forEach((channel) => {
    const list = versionDataCache[channel.id] || [];
    list.forEach((v) => {
      if (!v || !v.id || seenIds.has(String(v.id))) return;
      seenIds.add(String(v.id));
      const verText =
        v.version && v.version !== "N/A"
          ? v.version
          : `Code ${v.versionCode || v.id}`;
      options.push({
        label: `[${channel.name}] ${verText}`,
        version: v,
      });
    });
  });

  return options;
}

function displayDLCs(header, content, initialVersion = null) {
  header.textContent = "";
  while (content.firstChild) {
    content.removeChild(content.firstChild);
  }

  if (!hasValidUserToken) {
    header.appendChild(
      createLoginNotice(
        ". Sign in to download DLCs, pick older versions, and see which ones you own.",
        async () => {
          await Promise.all([fetchChannelData(), fetchDLCData()]);
          displayDLCs(header, content, initialVersion);
        },
      ),
    );
  }

  if (!dlcs || dlcs.length === 0) {
    const dlcSection = document.createElement("div");
    dlcSection.className = "dlc-list";
    const noDLCMessage = document.createElement("div");
    noDLCMessage.className = "no-dlc-message";
    noDLCMessage.innerText = "No DLCs available for this game.";
    dlcSection.appendChild(noDLCMessage);
    content.appendChild(dlcSection);
    return;
  }

  let selectedVersion = hasValidUserToken ? initialVersion : null;
  let ownedOnly = false;
  let renderSeq = 0;

  const controls = document.createElement("div");
  controls.className = "dlc-controls";

  if (appPlatform !== "PC") {
    const versionLabel = document.createElement("label");
    versionLabel.textContent = "Version:";

    const versionSelect = document.createElement("select");
    versionSelect.className = "dropdown";

    if (!hasValidUserToken) {
      const opt = document.createElement("option");
      opt.textContent = "Latest version (sign in for older versions)";
      versionSelect.appendChild(opt);
      versionSelect.disabled = true;
    } else {
      const versionOptions = collectVersionOptions();
      if (
        selectedVersion?.id &&
        !versionOptions.some(
          (o) => o.version && String(o.version.id) === String(selectedVersion.id),
        )
      ) {
        const customLabel = selectedVersion.version
          ? `${selectedVersion.version}`
          : `Code ${selectedVersion.versionCode || selectedVersion.id}`;
        versionOptions.push({ label: customLabel, version: selectedVersion });
      }

      versionOptions.forEach((optData, idx) => {
        const opt = document.createElement("option");
        opt.value = String(idx);
        opt.textContent = optData.label;
        if (
          selectedVersion?.id &&
          optData.version &&
          String(optData.version.id) === String(selectedVersion.id)
        ) {
          opt.selected = true;
        }
        versionSelect.appendChild(opt);
      });

      versionSelect.addEventListener("change", () => {
        const picked = versionOptions[Number(versionSelect.value)];
        selectedVersion = picked ? picked.version : null;
        renderList();
      });
    }

    controls.appendChild(versionLabel);
    controls.appendChild(versionSelect);
  }

  const hasAnyOwned = hasValidUserToken && dlcs.some((d) => d && d[4]);
  if (hasAnyOwned) {
    const ownedLabel = document.createElement("label");
    ownedLabel.className = "dlc-filter-label";

    const ownedCheckbox = document.createElement("input");
    ownedCheckbox.type = "checkbox";
    ownedCheckbox.checked = ownedOnly;
    ownedCheckbox.addEventListener("change", () => {
      ownedOnly = ownedCheckbox.checked;
      renderList();
    });

    ownedLabel.appendChild(ownedCheckbox);
    ownedLabel.appendChild(document.createTextNode("Owned only"));
    controls.appendChild(ownedLabel);
  }

  if (controls.childNodes.length > 0) {
    header.appendChild(controls);
  }

  const renderList = async () => {
    const seq = ++renderSeq;
    while (content.firstChild) {
      content.removeChild(content.firstChild);
    }

    const loading = document.createElement("div");
    loading.className = "no-dlc-message";
    loading.textContent = "Loading DLCs...";
    content.appendChild(loading);

    const { requiresLogin, items, unlisted } =
      await fetchDLCsForVersion(selectedVersion);
    if (seq !== renderSeq) return;

    while (content.firstChild) {
      content.removeChild(content.firstChild);
    }

    const dlcSection = document.createElement("div");
    dlcSection.className = "dlc-list";

    if (requiresLogin) {
      const msg = document.createElement("div");
      msg.className = "no-dlc-message";
      msg.textContent = "Sign in to view DLCs for older versions.";
      dlcSection.appendChild(msg);
      content.appendChild(dlcSection);
      return;
    }

    const filteredItems = ownedOnly
      ? items.filter((dlc) => dlc && dlc[4])
      : items;

    if (filteredItems.length === 0 && (ownedOnly || unlisted.length === 0)) {
      const noDLCMessage = document.createElement("div");
      noDLCMessage.className = "no-dlc-message";
      noDLCMessage.textContent = ownedOnly
        ? "No owned DLCs found for this version."
        : "No DLCs found for this version.";
      dlcSection.appendChild(noDLCMessage);
    } else {
      filteredItems.forEach((dlc) => {
        if (!dlc || !dlc[1]) return;

        const dlcItem = document.createElement("div");
        dlcItem.className = "list-item";

        const infoDiv = document.createElement("div");
        infoDiv.className = "list-item-info";
        infoDiv.textContent = dlc[2] || `DLC ID: ${dlc[1]}`;
        if (hasValidUserToken && dlc[4]) {
          const ownedSpan = document.createElement("span");
          ownedSpan.textContent = "Owned";
          infoDiv.appendChild(ownedSpan);
        }
        dlcItem.appendChild(infoDiv);

        const downloadButton = createDownloadButton(dlc, items);
        if (downloadButton) {
          dlcItem.appendChild(downloadButton);
        }
        dlcSection.appendChild(dlcItem);
      });
    }

    if (!ownedOnly && unlisted.length > 0) {
      const group = document.createElement("div");
      group.className = "asset-group";

      const details = document.createElement("details");
      details.className = "asset-group-details";

      const summary = document.createElement("summary");
      summary.textContent = `Other DLC files (${unlisted.length} ${unlisted.length === 1 ? "file" : "files"})`;
      details.appendChild(summary);

      const list = document.createElement("div");
      list.className = "dlc-list";
      unlisted.forEach((item) => {
        const row = document.createElement("div");
        row.className = "list-item";

        const infoDiv = document.createElement("div");
        infoDiv.className = "list-item-info";
        infoDiv.textContent = item.fileName;
        if (item.size > 0) {
          const sizeSpan = document.createElement("span");
          sizeSpan.textContent = formatFileSize(item.size);
          infoDiv.appendChild(sizeSpan);
        }
        row.appendChild(infoDiv);

        const dlBtn = document.createElement("button");
        dlBtn.className = "custom-button";
        dlBtn.textContent = "Download";
        dlBtn.addEventListener("click", () => downloadBuild(item.id));
        row.appendChild(dlBtn);

        list.appendChild(row);
      });

      details.appendChild(list);
      group.appendChild(details);
      dlcSection.appendChild(group);
    }

    content.appendChild(dlcSection);
  };

  renderList();
}

function createDownloadButton(dlc, sourceList = dlcs) {
  if (!dlc || !dlc[0]) return null;

  if (dlc[0] === "asset" && dlc[3]) {
    const downloadButton = document.createElement("button");
    downloadButton.className = "custom-button";
    downloadButton.style.marginLeft = "10px";
    downloadButton.innerText = "Download";
    downloadButton.addEventListener("click", () => downloadBuild(dlc[3]));
    return downloadButton;
  }
  else if (dlc[0] === "bundle" && Array.isArray(dlc[3])) {
    const viewBundleButton = document.createElement("button");
    viewBundleButton.className = "custom-button";
    viewBundleButton.style.marginLeft = "10px";
    viewBundleButton.innerText = "View Items";
    viewBundleButton.addEventListener("click", () => {
      showModal(`Items in Bundle: ${dlc[2] || 'Unnamed Bundle'}`, (header, contentContainer) => {
        if (header) header.remove();

        while (contentContainer.firstChild) {
          contentContainer.removeChild(contentContainer.firstChild);
        }
        contentContainer.className = 'dlc-list';

        let itemsFound = false;
        dlc[3].forEach((id) => {
          const matchingDLC = sourceList.find((tmpDLC) => tmpDLC && tmpDLC[1] === id && tmpDLC[0] === "asset");
          if (matchingDLC && matchingDLC[3]) {
            itemsFound = true;
            createVersion(
              contentContainer,
              null,
              matchingDLC[2],
              matchingDLC[3],
              null,
              null
            );
          }
        });

        if (!itemsFound) {
          const noItemsMessage = document.createElement("div");
          noItemsMessage.className = "no-dlc-message";
          noItemsMessage.textContent = "No downloadable asset items found in this bundle.";
          contentContainer.appendChild(noItemsMessage);
        }
      });
    });
    return viewBundleButton;
  }
  else {
    return null;
  }
}

function displayDowngradeOptions(header, versions) {
  // Clear previous header/versions content
  header.textContent = ''; // Simpler clearing for text/elements
  while (versions.firstChild) {
    versions.removeChild(versions.firstChild);
  }

  // Rebuild header content
  const headerText1 = document.createTextNode("Choose the ");
  const headerText2 = document.createTextNode("release channel ");
  const headerText3 = document.createTextNode("you want to use: ");
  const boldText = document.createElement("b");
  boldText.appendChild(headerText2);
  header.appendChild(headerText1);
  header.appendChild(boldText);
  header.appendChild(headerText3);

  createChannelDropdownToggle(header, versions);
}

function createChannelDropdownToggle(header, versions) {
  fetchChannelData().then((channels) => {
    const existingDropdown = header.querySelector('.dropdown');
    if (existingDropdown) existingDropdown.remove();
    const existingMsg = header.querySelector('.no-channels-message');
    if(existingMsg) existingMsg.remove();

    while (versions.firstChild) {
      versions.removeChild(versions.firstChild);
    }

    if (!channels || channels.length === 0) {
      const noChannelsMsg = document.createElement("span");
      noChannelsMsg.textContent = " No channels available.";
      noChannelsMsg.style.marginLeft = '5px';
      noChannelsMsg.className = 'no-channels-message';
      header.appendChild(noChannelsMsg);

      const noVersionsMessage = document.createElement('div');
      noVersionsMessage.className = "no-dlc-message";
      noVersionsMessage.textContent = "No release channels found.";
      versions.appendChild(noVersionsMessage);
      return;
    }

    const dropdown = document.createElement("select");
    dropdown.className = "dropdown";

    channels.forEach((channel) => {
      const option = document.createElement("option");
      option.value = channel.id;
      option.textContent = channel.name;
      dropdown.appendChild(option);
    });

    const loadingMsg = document.createElement('div');
    loadingMsg.textContent = 'Loading versions...';
    versions.appendChild(loadingMsg);
    fetchVersions(channels[0].id, versions);

    dropdown.addEventListener("change", () => {
      const selectedChannelId = dropdown.value;
      while (versions.firstChild) {
        versions.removeChild(versions.firstChild);
      }
      const loadingMsgChange = document.createElement('div');
      loadingMsgChange.textContent = 'Loading versions...';
      versions.appendChild(loadingMsgChange);
      fetchVersions(selectedChannelId, versions);
    });

    header.appendChild(dropdown);
    if (!hasValidUserToken) {
      header.appendChild(
        createLoginNotice(
          ". Only the LIVE channel is shown, and you'll need to log in to download.",
          () => displayDowngradeOptions(header, versions),
        ),
      );
    }
  }).catch(error => {
    console.error("Error setting up channel dropdown:", error);
    while (versions.firstChild) {
      versions.removeChild(versions.firstChild);
    }
    const errorMsg = document.createElement('div');
    errorMsg.className = "no-dlc-message";
    errorMsg.textContent = "Error loading channels.";
    versions.appendChild(errorMsg);
  });
}

const zIndexBase = 10010;

function showModal(title, contentFunction, closeable = true) {
  const modalCount = document.querySelectorAll(".custom-modal").length;

  const modalZIndex = zIndexBase + modalCount * 2;
  const backdropZIndex = modalZIndex - 1;

  const modal = document.createElement("div");
  modal.className = "custom-modal";
  modal.style.zIndex = modalZIndex;
  document.body.appendChild(modal);

  const backdrop = document.createElement("div");
  backdrop.className = "custom-backdrop";
  backdrop.style.zIndex = backdropZIndex;
  if (closeable) {
    backdrop.addEventListener("click", closeModal);
  }
  document.body.appendChild(backdrop);

  const titleElement = document.createElement("h2");
  titleElement.innerText = title;
  modal.appendChild(titleElement);

  const header = document.createElement("div");
  const content = document.createElement("div");

  function closeModal() {
    modal.remove();
    backdrop.remove();
  }

  contentFunction(header, content, closeModal);
  modal.appendChild(header);
  modal.appendChild(content);

  if (closeable) {
    const closeButton = document.createElement("button");
    closeButton.className = "custom-close-button";
    closeButton.innerText = "×";
    closeButton.addEventListener("click", closeModal);
    modal.appendChild(closeButton);
  }
}

async function fetchVersions(channelId, versionsContainer = null) {
  if (!channelId) return [];

  if (versionDataCache[channelId]) {
    if (versionsContainer) {
      displayVersions(versionDataCache[channelId], versionsContainer);
    }
    return versionDataCache[channelId];
  }

  if (versionsContainer) {
    while (versionsContainer.firstChild) {
      versionsContainer.removeChild(versionsContainer.firstChild);
    }
    const loadingMsg = document.createElement('div');
    loadingMsg.textContent = 'Fetching versions...';
    versionsContainer.appendChild(loadingMsg);
  }

  try {
    const response = await sendGraphQLWithFallback({
      variables: JSON.stringify({ releaseChannelID: channelId }),
      doc_id: "3973666182694273",
    });
    const edges = response?.data?.node?.binaries?.edges;
    if (!edges || !Array.isArray(edges)) {
      versionDataCache[channelId] = [];
      if (versionsContainer) displayVersions([], versionsContainer);
      return [];
    }

    const versionList = edges.map((edge) => {
      const node = edge?.node;
      if (!node) return null;
      return {
        version: node.version || 'N/A',
        changeLog: node.change_log || '',
        id: node.id,
        obb: node.obb_binary,
        versionCode: node.version_code
      };
    }).filter(Boolean);

    versionDataCache[channelId] = versionList;
    if (versionsContainer) {
      displayVersions(versionList, versionsContainer);
    }
    return versionList;
  } catch (error) {
    console.error("Failed to fetch versions:", error);
    if (versionsContainer) {
      while (versionsContainer.firstChild) {
        versionsContainer.removeChild(versionsContainer.firstChild);
      }
      const errorMsg = document.createElement('div');
      errorMsg.className = "no-dlc-message";
      errorMsg.textContent = "Error fetching versions.";
      errorMsg.style.color = 'red';
      versionsContainer.appendChild(errorMsg);
    }
    versionDataCache[channelId] = undefined;
    return [];
  }
}

function displayVersions(versionList, versionsContainer) {
  while (versionsContainer.firstChild) {
    versionsContainer.removeChild(versionsContainer.firstChild);
  }
  versionsContainer.className = 'downgrade-section';

  if (!versionList || versionList.length === 0) {
    const noVersionsMessage = document.createElement("div");
    noVersionsMessage.textContent = "No versions available for this channel.";
    noVersionsMessage.className = "no-dlc-message";
    versionsContainer.appendChild(noVersionsMessage);
  } else {
    versionList.forEach((version) => {
      if (!version || !version.id) return;
      createVersion(
        versionsContainer,
        version.version,
        version.changeLog,
        version.id,
        version.obb,
        version.versionCode
      );
    });
  }
}

function sendGraphQLRequest(requestData, { silentAuthError = false } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const graphURI = "https://graph.oculus.com/graphql";
    xhr.open("POST", graphURI, true);
    xhr.setRequestHeader("Content-Type", "application/x-www-form-urlencoded");
    xhr.onreadystatechange = function () {
      if (xhr.readyState === 4) {
        if (xhr.status === 200) {
          const response = JSON.parse(xhr.responseText);
          resolve(response);
        } else {
          try {
            const errorResponse = JSON.parse(xhr.responseText);
            if (errorResponse.error && errorResponse.error.code === 190) {
              if (!silentAuthError) {
                showModal("Session Error", (header, _) => {
                  const headerText1 = document.createTextNode(
                    "Error validating access token. Please log into ",
                  );
                  const headerText3 = document.createTextNode(" and try again.");
                  const link = document.createElement("a");
                  link.className = "custom-link";
                  link.href = "https://secure.oculus.com";
                  link.target = "_blank";
                  link.textContent = "secure.oculus.com";
                  header.appendChild(headerText1);
                  header.appendChild(link);
                  header.appendChild(headerText3);
                });
              }
            } else {
              console.error(
                "Request failed with status:",
                xhr.status,
                xhr.responseText,
              );
            }
          } catch (e) {
            console.error("Failed to parse error response:", e);
          }
          reject(xhr.status);
        }
      }
    };
    xhr.send(requestData);
  });
}

function createVersion(parentContainer, version, changeLog, id, obb, versionCode) {
  const versionRow = document.createElement("div");
  versionRow.className = "list-item";

  const infoDiv = document.createElement("div");
  infoDiv.className = "list-item-info";

  let primaryText = "";
  if (version && version !== 'N/A') {
    primaryText = `Version: ${version}`;
    if (versionCode) primaryText += ` (Code: ${versionCode})`;
  } else if (versionCode) {
    primaryText = `Version Code: ${versionCode}`;
  } else {
    primaryText = changeLog || `Asset ID: ${id}`;
    changeLog = null;
  }
  infoDiv.textContent = primaryText;

  if (changeLog) {
    const changeLogSpan = document.createElement("span");
    changeLogSpan.textContent = `Changelog: ${changeLog || '–'}`;
    infoDiv.appendChild(changeLogSpan);
  }

  const actionsDiv = document.createElement("div");
  actionsDiv.className = "list-item-actions";

  if (appPlatform !== "PC" && versionCode != null && dlcs && dlcs.length > 0) {
    const dlcButton = document.createElement("button");
    dlcButton.className = "custom-button";
    dlcButton.innerText = "DLCs";
    dlcButton.addEventListener("click", () => {
      showModal(
        "DLC Downloads",
        (header, content) =>
          displayDLCs(header, content, { id, version, versionCode, obb }),
        true,
      );
    });
    actionsDiv.appendChild(dlcButton);
  }

  const downloadButton = document.createElement("button");
  downloadButton.className = "custom-button";
  downloadButton.innerText = "Download";
  downloadButton.addEventListener("click", () => {
    downloadBuild(id, versionCode, obb ? obb.id : null);
  });
  actionsDiv.appendChild(downloadButton);

  versionRow.appendChild(infoDiv);
  versionRow.appendChild(actionsDiv);

  parentContainer.appendChild(versionRow);
}

async function downloadBuild(binaryId, versionCode, obbId) {
  accessToken = await ensureAccessToken();
  if (accessToken) {
      try {
        const manifestResponse = await fetch(getManifestURI(binaryId));
        if (manifestResponse.status === 200) {
          const arrayBuffer = await manifestResponse.arrayBuffer();
          const unzip = new Zlib.Unzip(new Uint8Array(arrayBuffer));
          const manifest = unzip.decompress("manifest.json");
          const manifestJSON = JSON.parse(new TextDecoder().decode(manifest));
          const files = manifestJSON.files;

          window.onbeforeunload = () =>
            "You are about to leave this page. Your download will not complete.";

          const customContent = async (header, versions, closeModal) => {
            const headerText1 = document.createTextNode(
              "Currently downloading: ",
            );
            const headerText2 = document.createTextNode(
              manifestJSON.canonicalName,
            );
            const boldText = document.createElement("b");
            boldText.appendChild(headerText2);
            header.appendChild(headerText1);
            header.appendChild(boldText);

            try {
              const progressIndicator = createProgressIndicator(versions);
              let dirHandle;
              try {
                dirHandle = await self.showDirectoryPicker({
                  startIn: "downloads",
                });
                while (
                  (await dirHandle.queryPermission({ mode: "readwrite" })) !==
                  "granted"
                ) {
                  await dirHandle.requestPermission({ mode: "readwrite" });
                }
              } catch (e) {
                closeModal();
                return;
              }

              for (let i = 0; true; i++) {
                let directoryName =
                  i === 0
                    ? manifestJSON.canonicalName
                    : `${manifestJSON.canonicalName} (${i})`;
                try {
                  await dirHandle.getDirectoryHandle(directoryName);
                } catch {
                  dirHandle = await dirHandle.getDirectoryHandle(
                    directoryName,
                    { create: true },
                  );
                  break;
                }
              }

              const totalSize = Object.values(files).reduce(
                (total, file) => total + file.size,
                0,
              );
              let currentSize = 0;

              const downloadFile = async (key) => {
                let path = key.split(/\\|\//);
                let currentDir = dirHandle;
                while (path.length > 1) {
                  currentDir = await currentDir.getDirectoryHandle(
                    path.shift(),
                    { create: true },
                  );
                }

                try {
                  let newFileHandle;
                  try {
                    newFileHandle = await currentDir.getFileHandle(path, {
                      create: true,
                    });
                  } catch (error) {
                    if (error.name === "TypeError") {
                      console.error(
                        "getFileHandle failed due to restricted file type:",
                        error,
                      );
                      const errorMSG = document.createElement("div");
                      errorMSG.textContent = `Download failed for file "${path.join("/")}". This issue is a Chrome restrictions on Windows for certain file types like .dll, .ini, and .cfg. Use Linux or macOS if possible.`;
                      errorMSG.style.color = "red";
                      versions.appendChild(errorMSG);
                      return;
                    } else {
                      throw error;
                    }
                  }

                  const writable = await newFileHandle.createWritable();

                  for (const segment of files[key].segments) {
                    const response = await fetch(
                      getSegmentURI(binaryId, segment[1]),
                    );
                    const arrayBuffer = await response.arrayBuffer();
                    const inflate = new Zlib.Inflate(
                      new Uint8Array(arrayBuffer),
                    );
                    const inflated = inflate.decompress();
                    await writable.write(inflated);
                    currentSize += segment[2];
                    progressIndicator.style.width =
                      (currentSize / totalSize) * 100 + "%";
                  }
                  await writable.close();
                } catch (error) {
                  console.error(
                    "An unexpected error occurred during download:",
                    error,
                  );
                  const errorMSG = document.createElement("div");
                  errorMSG.textContent = `An unexpected error occurred: ${error.message}`;
                  errorMSG.style.color = "red";
                  versions.appendChild(errorMSG);
                }
              };

              await Promise.all(Object.keys(files).map(downloadFile));

              closeModal();
              window.onbeforeunload = null;
            } catch (e) {
              console.error(e);
              const errorMSG = document.createElement("div");
              const error = document.createTextNode(e);
              errorMSG.appendChild(error);
              errorMSG.style.color = "red";
              versions.appendChild(errorMSG);
              window.onbeforeunload = null;
            }
          };
          showModal("Downloading...", customContent, false);
        } else {
          console.info("Probably a mobile build (or not purchased)");
          if (versionCode == null) {
            const singleFiles = [];
            if (obbId != null) {
              singleFiles.push({ url: getDownloadURI(obbId), important: true });
            }
            singleFiles.push({ url: getDownloadURI(binaryId), important: true });
            await downloadMobileFiles(singleFiles);
            return;
          }

          const binaryAssets = await fetchBinaryAssets(
            binaryId,
            versionCode,
            obbId,
            accessToken,
          );
          const mainBinaryId = binaryAssets?.mainBinary?.id || binaryId;
          const mainUrl = getDownloadURI(mainBinaryId);
          const mainFile = await probeDownloadHeader(mainUrl, true);
          if (!mainFile) return;

          const mainItem = {
            url: mainUrl,
            filename: mainFile.fileName || binaryAssets?.mainBinary?.fileName || null,
            fileName:
              mainFile.fileName ||
              binaryAssets?.mainBinary?.fileName ||
              `app_${mainBinaryId}.apk`,
            size:
              Number(mainFile.contentLength) ||
              binaryAssets?.mainBinary?.size ||
              0,
            important: true,
            alreadyVerified: true,
          };

          const resolvedObb = binaryAssets?.obbBinary;
          const resolvedObbId = resolvedObb?.id || obbId;
          const obbItem =
            resolvedObbId != null
              ? {
                  url: resolvedObb?.uri
                    ? appendAccessToken(resolvedObb.uri, accessToken)
                    : getDownloadURI(resolvedObbId),
                  filename: resolvedObb?.fileName || null,
                  fileName:
                    resolvedObb?.fileName || `obb_${resolvedObbId}.obb`,
                  size: resolvedObb?.size || 0,
                  important: true,
                }
              : null;

          const appAssets = (binaryAssets?.assets || [])
            .filter((asset) => !asset.isDlc && asset.uri)
            .filter(
              (asset) =>
                !isDuplicateApkAsset(asset.fileName, asset.size, {
                  fileName: mainItem.filename,
                  size: mainItem.size,
                }),
            )
            .map((asset) => ({
              url: appendAccessToken(asset.uri, accessToken),
              filename: asset.fileName,
              fileName: asset.fileName,
              size: asset.size || 0,
              isRequired: asset.isRequired,
              important: false,
            }));

          if (appAssets.length === 0) {
            const directFiles = [mainItem];
            if (obbItem) directFiles.push(obbItem);
            await downloadMobileFiles(directFiles);
            return;
          }

          const requiredFiles = [mainItem];
          if (obbItem) requiredFiles.push(obbItem);
          appAssets.forEach((asset) => {
            if (asset.isRequired) requiredFiles.push(asset);
          });
          const optionalFiles = appAssets.filter((asset) => !asset.isRequired);

          showAssetSelectionModal({ requiredFiles, optionalFiles });
        }
      } catch (error) {
        console.error("Network error:", error);
      }
    } else {
      const customContent = (header, versions) => {
        const headerText1 = document.createTextNode(
          "No oculus.com login found, please log into ",
        );
        const headerText2 = document.createTextNode("secure.oculus.com");
        const headerText3 = document.createTextNode(" and try again");
        const link = document.createElement("a");
        link.className = "custom-link";
        link.href = "https://secure.oculus.com";
        link.target = "_blank";
        link.appendChild(headerText2);
        header.appendChild(headerText1);
        header.appendChild(link);
        header.appendChild(headerText3);
      };

      showModal("No access_token found", customContent);
    }
}

function findMatchingBinary(response, binaryId, versionCode) {
  const entries = response?.data?.app_binary_info?.info || [];
  const binaries = entries.map((entry) => entry?.binary).filter(Boolean);
  if (binaries.length === 0) return null;

  const byId = binaries.find((bin) => String(bin.id) === String(binaryId));
  if (byId) return byId;

  const byVersion = binaries.filter(
    (bin) => String(bin.version_code) === String(versionCode),
  );
  return byVersion.length === 1 ? byVersion[0] : null;
}

function isDuplicateApkAsset(assetFileName, assetSize, mainBinary) {
  if (!mainBinary || !assetFileName) return false;
  if (!assetFileName.toLowerCase().endsWith(".apk")) return false;
  if (mainBinary.fileName && assetFileName !== mainBinary.fileName) {
    return false;
  }
  return (
    mainBinary.size > 0 &&
    Number(assetSize) > 0 &&
    Number(assetSize) === Number(mainBinary.size)
  );
}

function normalizeBinaryDetailsNode(node, fallbackBinaryId) {
  const mainId = String(node.id || fallbackBinaryId);
  const mainBinary = {
    id: mainId,
    fileName: node.file_name || null,
    size: Number(node.size) || 0,
    uri: node.uri || null,
  };
  const obbNode = node.obb_binary;
  const obbBinary =
    obbNode && obbNode.id
      ? {
          id: String(obbNode.id),
          fileName: obbNode.file_name || null,
          size: Number(obbNode.size) || 0,
          uri: obbNode.uri || null,
        }
      : null;

  const seenIds = new Set([mainId]);
  if (obbBinary) seenIds.add(obbBinary.id);

  const rawAssets = node.asset_files?.nodes || [];
  const assets = [];
  rawAssets.forEach((item) => {
    if (!item) return;
    const id = item.id ? String(item.id) : extractAssetId(item.uri);
    if (id && seenIds.has(id)) return;
    if (id) seenIds.add(id);

    if (isDuplicateApkAsset(item.file_name, item.size, mainBinary)) return;

    const isDlc =
      Boolean(item.iap_item) || item.asset_file_type === "STORE";
    assets.push({
      id,
      fileName: item.file_name || (id ? `asset_${id}` : "asset"),
      size: Number(item.size) || 0,
      uri: item.uri || (id ? `https://securecdn.oculus.com/binaries/download/?id=${id}` : null),
      isRequired: isDlc ? false : Boolean(item.is_required),
      isDlc,
      assetFileType: item.asset_file_type || "DEFAULT",
    });
  });

  return {
    source: "binary_details",
    mainBinary,
    obbBinary,
    assets,
    storeOnly: false,
  };
}

function normalizeFallbackAssets({
  moreNode,
  infoBinary,
  binaryId,
  obbId,
  knownDlcAssetIds,
}) {
  const mainId = String(moreNode?.id || infoBinary?.id || binaryId);
  const mainBinary = {
    id: mainId,
    fileName: moreNode?.file_name || null,
    size: Number(moreNode?.size) || 0,
    uri: moreNode?.uri || null,
  };

  const obbNode = moreNode?.obb_binary;
  const obbBinary =
    obbNode && obbNode.id
      ? {
          id: String(obbNode.id),
          fileName: obbNode.file_name || null,
          size: Number(obbNode.size) || 0,
          uri: obbNode.uri || null,
        }
      : obbId
        ? { id: String(obbId), fileName: null, size: 0, uri: null }
        : null;

  const defaultCount = moreNode?.defaultAssetFileCount?.count_up_to;
  const langCount = moreNode?.languagePackAssetFileCount?.count_up_to;
  const storeCount = moreNode?.storeAssetFileCount?.count_up_to;
  const storeOnly =
    defaultCount === 0 && langCount === 0 && Number(storeCount) > 0;

  const seenIds = new Set([mainId]);
  if (obbBinary) seenIds.add(obbBinary.id);

  const edges = infoBinary?.asset_files?.edges || [];
  const assets = [];
  edges.forEach((edge) => {
    const item = edge?.node;
    if (!item?.uri) return;
    const id = extractAssetId(item.uri);
    if (id && seenIds.has(id)) return;
    if (id) seenIds.add(id);

    if (isDuplicateApkAsset(item.file_name, item.size, mainBinary)) return;

    const isKnownDlc = id && knownDlcAssetIds && knownDlcAssetIds.has(id);
    const isDlc = storeOnly || Boolean(isKnownDlc);
    assets.push({
      id,
      fileName: item.file_name || (id ? `asset_${id}` : "asset"),
      size: Number(item.size) || 0,
      uri: item.uri,
      isRequired: !isDlc,
      isDlc,
      assetFileType: isDlc ? "STORE" : "DEFAULT",
    });
  });

  return {
    source: "fallback",
    mainBinary,
    obbBinary,
    assets,
    storeOnly,
  };
}

async function fetchBinaryAssets(binaryId, versionCode, obbId, token) {
  if (!binaryId || !token) return null;
  const cacheKey = String(binaryId);
  if (binaryAssetsCache[cacheKey]) {
    return binaryAssetsCache[cacheKey];
  }

  // Primary query: returns is_required and asset_file_type for each asset
  try {
    const detailsReq = buildGraphQLRequestData({
      access_token: token,
      variables: JSON.stringify({ binaryID: String(binaryId) }),
      doc_id: "4734929166632773",
    });
    const detailsResp = await sendGraphQLRequest(detailsReq, {
      silentAuthError: true,
    });
    if (detailsResp?.data?.node && !detailsResp.errors) {
      const normalized = normalizeBinaryDetailsNode(
        detailsResp.data.node,
        binaryId,
      );
      binaryAssetsCache[cacheKey] = normalized;
      return normalized;
    }
  } catch (error) {
    console.info("Binary details query failed, using fallback:", error);
  }

  // Fallback for binaries with many IAP nodes (e.g. Beat Saber)
  const moreDetailsPromise = sendGraphQLRequest(
    buildGraphQLRequestData({
      access_token: token,
      variables: JSON.stringify({ binaryID: String(binaryId) }),
      doc_id: "24072064135771905",
    }),
    { silentAuthError: true },
  )
    .then((resp) => (resp && !resp.errors ? resp.data?.node || null : null))
    .catch(() => null);

  const infoPromise =
    versionCode != null && applicationID
      ? sendGraphQLRequest(
          buildAppBinaryInfoRequestData(applicationID, versionCode, token),
          { silentAuthError: true },
        )
          .then((resp) => findMatchingBinary(resp, binaryId, versionCode))
          .catch(() => null)
      : Promise.resolve(null);

  const [moreNode, infoBinary] = await Promise.all([
    moreDetailsPromise,
    infoPromise,
  ]);
  if (!moreNode && !infoBinary) {
    return null;
  }

  const knownDlcAssetIds = new Set(
    (dlcs || [])
      .filter((d) => d && d[0] === "asset" && d[3])
      .map((d) => String(d[3])),
  );

  const normalized = normalizeFallbackAssets({
    moreNode,
    infoBinary,
    binaryId,
    obbId,
    knownDlcAssetIds,
  });
  binaryAssetsCache[cacheKey] = normalized;
  return normalized;
}

function buildDlcFileNameMap(latestAssets, dlcList) {
  const assetIdToDlc = new Map();
  (dlcList || []).forEach((dlc) => {
    if (dlc && dlc[0] === "asset" && dlc[3]) {
      assetIdToDlc.set(String(dlc[3]), {
        id: dlc[1],
        name: dlc[2],
        owned: Boolean(dlc[4]),
      });
    }
  });

  const fileNameMap = new Map();
  (latestAssets?.assets || []).forEach((asset) => {
    if (!asset?.id || !asset?.fileName) return;
    const matched = assetIdToDlc.get(String(asset.id));
    if (matched) {
      fileNameMap.set(asset.fileName, matched);
    }
  });
  return fileNameMap;
}

function buildVersionDlcList({ versionAssets, dlcList, dlcFileNameMap }) {
  const mappedAssets = [];
  const unlisted = [];
  const availableIapIds = new Set();

  (versionAssets?.assets || []).forEach((asset) => {
    if (!asset?.id) return;
    const mapped = asset.fileName ? dlcFileNameMap.get(asset.fileName) : null;
    if (mapped) {
      availableIapIds.add(mapped.id);
      mappedAssets.push([
        "asset",
        mapped.id,
        mapped.name,
        String(asset.id),
        mapped.owned,
        asset.size || 0,
      ]);
    } else if (asset.isDlc) {
      unlisted.push({
        id: String(asset.id),
        fileName: asset.fileName || `asset_${asset.id}`,
        size: asset.size || 0,
        uri: asset.uri || null,
      });
    }
  });

  const bundles = [];
  (dlcList || []).forEach((dlc) => {
    if (!dlc || dlc[0] !== "bundle" || !Array.isArray(dlc[3])) return;
    const matchingItems = dlc[3].filter((itemId) =>
      availableIapIds.has(itemId),
    );
    if (matchingItems.length > 0) {
      bundles.push(["bundle", dlc[1], dlc[2], matchingItems, Boolean(dlc[4])]);
    }
  });

  return {
    items: [...bundles, ...mappedAssets],
    unlisted,
  };
}

async function getDlcFileNameMap(token) {
  if (dlcFileNameMapCache) return dlcFileNameMapCache;
  if (!latestSupportedBinary?.id || !token) return new Map();

  if (!dlcDataCache) await fetchDLCData();
  const latestAssets = await fetchBinaryAssets(
    latestSupportedBinary.id,
    latestSupportedBinary.versionCode,
    null,
    token,
  );
  dlcFileNameMapCache = buildDlcFileNameMap(latestAssets, dlcs);
  return dlcFileNameMapCache;
}

async function fetchDLCsForVersion(version) {
  if (!dlcDataCache) await fetchDLCData();

  if (
    !version ||
    !version.id ||
    appPlatform === "PC" ||
    (latestSupportedBinary &&
      String(version.id) === String(latestSupportedBinary.id))
  ) {
    return {
      requiresLogin: false,
      items: dlcs || [],
      unlisted: [],
    };
  }

  const cacheKey = String(version.id);
  if (versionDlcCache[cacheKey]) {
    return versionDlcCache[cacheKey];
  }

  const token = await getUserAccessToken();
  if (!token) {
    return {
      requiresLogin: true,
      items: [],
      unlisted: [],
    };
  }

  const [dlcFileNameMap, versionAssets] = await Promise.all([
    getDlcFileNameMap(token),
    fetchBinaryAssets(
      version.id,
      version.versionCode,
      version.obb?.id ?? null,
      token,
    ),
  ]);

  if (!versionAssets) {
    return {
      requiresLogin: false,
      items: [],
      unlisted: [],
    };
  }

  const result = {
    requiresLogin: false,
    ...buildVersionDlcList({
      versionAssets,
      dlcList: dlcs,
      dlcFileNameMap,
    }),
  };
  versionDlcCache[cacheKey] = result;
  return result;
}

function extractAssetId(uri) {
  try {
    return new URL(uri).searchParams.get("id");
  } catch {
    return null;
  }
}

function appendAccessToken(uri, token) {
  const separator = uri.includes("?") ? "&" : "?";
  return `${uri}${separator}access_token=${token}`;
}

function extractFileNameFromDisposition(disposition) {
  if (!disposition) return null;
  const match = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  return match ? decodeURIComponent(match[1].trim()) : null;
}

function buildAppBinaryInfoRequestData(appId, versionCode, token = accessToken) {
  return `access_token=${token}&doc=query ($params: AppBinaryInfoArgs!) { app_binary_info(args: $params) { info { binary { ... on AndroidBinary { id package_name version_code asset_files { edges { node { ... on AssetFile { file_name uri size } } } } } } } }}&variables={\"params\":{\"app_params\":[{\"app_id\":\"${appId}\",\"version_code\":\"${versionCode}\"}]}}`;
}

async function probeDownloadHeader(uri, important) {
  try {
    const response = await fetch(uri, {
      method: "HEAD",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    });

    if (response.ok) {
      return {
        fileName: extractFileNameFromDisposition(
          response.headers.get("content-disposition"),
        ),
        contentLength: response.headers.get("content-length"),
      };
    }

    console.info(
      "Couldn't access download link because you probably haven't purchased it",
    );
    if (important) {
      showDownloadAccessErrorModal();
    }
    return null;
  } catch (error) {
    console.error("Network error:", error);
    return null;
  }
}

function showDownloadAccessErrorModal() {
  showModal("Info", (header) => {
    header.appendChild(
      document.createTextNode(
        "It seems like DownQuest wasn't able to generate all required download links. This is most likely the case because you don't own the content or have been logged out.",
      ),
    );
  });
}

function openFilesInTabs(files) {
  files.forEach((file) => {
    if (file.alreadyVerified) {
      window.open(file.url, "_blank");
    } else {
      openURI(file.url, Boolean(file.important));
    }
  });
}

function formatFileSize(bytes) {
  const num = Number(bytes) || 0;
  if (num <= 0) return "";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = num;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }
  const decimals = unitIndex >= 2 ? 2 : unitIndex === 1 ? 1 : 0;
  return `${value.toFixed(decimals)} ${units[unitIndex]}`;
}

function showAssetSelectionModal({ requiredFiles, optionalFiles }) {
  const selections = [];
  let downloadsPermissionReady = false;
  hasDownloadsPermission().then((granted) => {
    downloadsPermissionReady = granted;
  });

  showModal("Select files to download", (header, content, closeModal) => {
    header.textContent =
      "Choose which files to download for this version. Required files are selected by default.";

    const updateButtonLabel = () => {
      const selected = selections.filter((entry) => entry.checkbox.checked);
      const totalSize = selected.reduce(
        (sum, entry) => sum + (entry.file.size || 0),
        0,
      );
      const sizePart = totalSize > 0 ? `, ${formatFileSize(totalSize)}` : "";
      downloadBtn.disabled = selected.length === 0;
      downloadBtn.textContent = `Download selected (${selected.length} ${selected.length === 1 ? "file" : "files"}${sizePart})`;
    };

    const buildGroup = (title, files, defaultChecked) => {
      if (!files || files.length === 0) return;

      const group = document.createElement("div");
      group.className = "asset-group";

      const groupHeader = document.createElement("label");
      groupHeader.className = "asset-group-header";

      const groupCheckbox = document.createElement("input");
      groupCheckbox.type = "checkbox";
      groupCheckbox.checked = defaultChecked;

      const groupSize = files.reduce((sum, f) => sum + (f.size || 0), 0);
      const sizeText = groupSize > 0 ? `, ${formatFileSize(groupSize)}` : "";
      const groupLabel = document.createElement("span");
      groupLabel.textContent = `${title} (${files.length} ${files.length === 1 ? "file" : "files"}${sizeText})`;

      groupHeader.appendChild(groupCheckbox);
      groupHeader.appendChild(groupLabel);
      group.appendChild(groupHeader);

      const details = document.createElement("details");
      details.className = "asset-group-details";
      if (files.length <= 10) {
        details.open = true;
      }

      const summary = document.createElement("summary");
      summary.textContent = `Show ${files.length} ${files.length === 1 ? "file" : "files"}`;
      details.appendChild(summary);

      const list = document.createElement("div");
      list.className = "asset-file-list";

      const groupCheckboxes = [];
      const syncGroupCheckbox = () => {
        const checkedCount = groupCheckboxes.filter((cb) => cb.checked).length;
        groupCheckbox.checked = checkedCount === groupCheckboxes.length;
        groupCheckbox.indeterminate =
          checkedCount > 0 && checkedCount < groupCheckboxes.length;
      };

      files.forEach((file) => {
        const row = document.createElement("label");
        row.className = "asset-file-row";

        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = defaultChecked;
        cb.addEventListener("change", () => {
          syncGroupCheckbox();
          updateButtonLabel();
        });
        groupCheckboxes.push(cb);
        selections.push({ checkbox: cb, file });

        const nameSpan = document.createElement("span");
        nameSpan.className = "asset-file-name";
        nameSpan.textContent = file.fileName || file.filename || "file";
        nameSpan.title = nameSpan.textContent;

        const sizeSpan = document.createElement("span");
        sizeSpan.className = "asset-file-size";
        sizeSpan.textContent = formatFileSize(file.size);

        row.appendChild(cb);
        row.appendChild(nameSpan);
        row.appendChild(sizeSpan);
        list.appendChild(row);
      });

      groupCheckbox.addEventListener("change", () => {
        groupCheckboxes.forEach((cb) => {
          cb.checked = groupCheckbox.checked;
        });
        groupCheckbox.indeterminate = false;
        updateButtonLabel();
      });

      details.appendChild(list);
      group.appendChild(details);
      content.appendChild(group);
    };

    buildGroup("Required files", requiredFiles, true);
    buildGroup("Optional files", optionalFiles, false);

    const actions = document.createElement("div");
    actions.className = "modal-actions";

    const downloadBtn = document.createElement("button");
    downloadBtn.className = "custom-button";
    downloadBtn.addEventListener("click", () => {
      const selectedFiles = selections
        .filter((entry) => entry.checkbox.checked)
        .map((entry) => entry.file);
      if (selectedFiles.length === 0) return;

      // Request downloads permission synchronously while user gesture is active
      const needsPermPrompt =
        selectedFiles.length > 1 && !downloadsPermissionReady;
      const permPromise = needsPermPrompt
        ? requestDownloadsPermission()
        : Promise.resolve(downloadsPermissionReady);

      closeModal();
      permPromise.then(async (granted) => {
        if (granted) {
          const res = await downloadFilesViaAPI(selectedFiles);
          if (res.ok) return;
        }
        if (selectedFiles.length === 1) {
          await downloadMobileFiles(selectedFiles);
        } else {
          openFilesInTabs(selectedFiles);
        }
      });
    });

    actions.appendChild(downloadBtn);
    content.appendChild(actions);
    updateButtonLabel();
  });
}

async function downloadMobileFiles(files) {
  if (!files || files.length === 0) return;

  if (files.length === 1) {
    const file = files[0];
    if (!file.alreadyVerified) {
      const info = await probeDownloadHeader(file.url, Boolean(file.important));
      if (!info) return;
      if (!file.filename && info.fileName) file.filename = info.fileName;
      file.alreadyVerified = true;
    }
    if (await hasDownloadsPermission()) {
      const res = await downloadFilesViaAPI([file]);
      if (res.ok) return;
    }
    window.open(file.url, "_blank");
    return;
  }

  if (await hasDownloadsPermission()) {
    const res = await downloadFilesViaAPI(files);
    if (res.ok) return;
    openFilesInTabs(files);
    return;
  }

  showModal("Download multiple files", (header, content, closeModal) => {
    header.textContent = `This build has ${files.length} files. Allowing browser downloads lets DownQuest download them directly without getting blocked by the popup blocker.`;

    const actions = document.createElement("div");
    actions.className = "downgrade-section";
    actions.style.display = "flex";
    actions.style.gap = "10px";

    const allowBtn = document.createElement("button");
    allowBtn.className = "custom-button";
    allowBtn.textContent = "Allow and download";
    allowBtn.addEventListener("click", () => {
      // Request synchronously inside click handler to keep the user gesture
      const permPromise = requestDownloadsPermission();
      closeModal();
      permPromise.then(async (granted) => {
        if (granted) {
          const res = await downloadFilesViaAPI(files);
          if (res.ok) return;
        }
        openFilesInTabs(files);
      });
    });

    const tabsBtn = document.createElement("button");
    tabsBtn.className = "custom-button";
    tabsBtn.textContent = "Use tabs instead";
    tabsBtn.addEventListener("click", () => {
      closeModal();
      openFilesInTabs(files);
    });

    actions.appendChild(allowBtn);
    actions.appendChild(tabsBtn);
    content.appendChild(actions);
  });
}

async function openURI(uri, important) {
  const info = await probeDownloadHeader(uri, important);
  if (info) {
    window.open(uri, "_blank");
  }
  return info;
}

function createProgressIndicator(parent) {
  const progressIndicatorBackground = document.createElement("div");
  progressIndicatorBackground.className = "progress-indicator-background";
  parent.appendChild(progressIndicatorBackground);

  const progressIndicator = document.createElement("div");
  progressIndicator.className = "progress-indicator";
  progressIndicatorBackground.appendChild(progressIndicator);

  return progressIndicator;
}

function getManifestURI(id) {
  return `https://securecdn.oculus.com/binaries/download/?access_token=${accessToken}&id=${id}&get_manifest=1`;
}

function getDownloadURI(id) {
  return `https://securecdn.oculus.com/binaries/download/?id=${id}&access_token=${accessToken}`;
}

function getSegmentURI(binaryId, segmentSha256) {
  return `https://securecdn.oculus.com/binaries/segment/?access_token=${accessToken}&binary_id=${binaryId}&segment_sha256=${segmentSha256}`;
}

function startDrag(e) {
  if (e.button !== 0 || e.target.tagName === 'BUTTON') return;

  draggedElement = e.currentTarget;
  isDragging = true;
  didDragOccur = false;
  draggedElement.classList.add("dragging");

  const rect = draggedElement.getBoundingClientRect();
  offsetX = e.clientX - rect.left;
  offsetY = e.clientY - rect.top;

  draggedElement.style.position = 'fixed';
  draggedElement.style.bottom = 'auto'; // Override initial bottom/right
  draggedElement.style.right = 'auto';
  draggedElement.style.left = `${rect.left}px`;
  draggedElement.style.top = `${rect.top}px`;

  document.addEventListener("mousemove", handleDrag, { passive: false });
  document.addEventListener("mouseup", stopDrag);

  e.preventDefault();
}

function handleDrag(e) {
  if (!isDragging || !draggedElement) return;
  didDragOccur = true;

  let newX = e.clientX - offsetX;
  let newY = e.clientY - offsetY;

  const PADDING = 5;
  newX = Math.max(PADDING, Math.min(newX, window.innerWidth - draggedElement.offsetWidth - PADDING));
  newY = Math.max(PADDING, Math.min(newY, window.innerHeight - draggedElement.offsetHeight - PADDING));

  draggedElement.style.left = `${newX}px`;
  draggedElement.style.top = `${newY}px`;

  e.preventDefault();
}

function stopDrag() {
  if (!isDragging || !draggedElement) return;

  isDragging = false;
  draggedElement.classList.remove("dragging");

  document.removeEventListener("mousemove", handleDrag);
  document.removeEventListener("mouseup", stopDrag);

  setTimeout(() => { didDragOccur = false; }, 0);

  draggedElement = null;
}
