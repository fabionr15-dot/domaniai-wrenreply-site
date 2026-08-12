/**
 * WrenReply embeddable widget.
 *
 * The customer pastes one line before </body>:
 *   <script src="https://wrenreply.com/wren.js" data-key="THEIR_WIDGET_KEY" defer></script>
 *
 * Constraints this file is written against:
 *  - It runs on somebody else's website, so it must not touch globals, must not
 *    load anything external, and must not collide with the host page's CSS. All
 *    styling is scoped inside a shadow root.
 *  - It must fail silently. A broken chat bubble is bad; a broken customer
 *    website is a cancelled subscription.
 */
(function () {
  "use strict";

  var script = document.currentScript ||
    document.querySelector("script[data-key][src*='wren']");
  if (!script) return;

  var config = {
    key: script.getAttribute("data-key"),
    api: script.getAttribute("data-api") || "https://api.wrenreply.com/chat",
    name: script.getAttribute("data-name") || "Wren",
    accent: script.getAttribute("data-accent") || "#2F6B4F",
    greeting: script.getAttribute("data-greeting") ||
      "Hi! Ask me anything about our services.",
    position: script.getAttribute("data-position") === "left" ? "left" : "right",
  };

  if (!config.key) return;

  var conversationId = null;
  var busy = false;
  var opened = false;

  // ---------------------------------------------------------------------
  // Shadow DOM so the host page's stylesheet cannot reach in, and ours
  // cannot leak out.
  // ---------------------------------------------------------------------
  var host = document.createElement("div");
  host.setAttribute("data-wrenreply", "");
  host.style.cssText = "position:fixed;z-index:2147483000;bottom:0;" +
    (config.position === "left" ? "left:0;" : "right:0;");
  var root = host.attachShadow ? host.attachShadow({ mode: "open" }) : null;
  if (!root) return; // Very old browser: do nothing rather than break the page.

  var style = document.createElement("style");
  style.textContent = [
    ":host,*{box-sizing:border-box}",
    ".launcher{margin:0 20px 20px;width:56px;height:56px;border-radius:50%;border:0;",
    "cursor:pointer;background:" + config.accent + ";color:#fff;display:flex;",
    "align-items:center;justify-content:center;box-shadow:0 4px 16px rgba(0,0,0,.22);",
    "transition:transform .15s ease}",
    ".launcher:hover{transform:scale(1.06)}",
    ".launcher svg{width:26px;height:26px;fill:currentColor}",
    ".panel{display:none;flex-direction:column;margin:0 20px 20px;width:370px;",
    "max-width:calc(100vw - 40px);height:520px;max-height:calc(100vh - 120px);",
    "background:#fff;border-radius:14px;overflow:hidden;font-family:-apple-system,",
    "BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;",
    "box-shadow:0 12px 40px rgba(0,0,0,.24)}",
    ".panel.open{display:flex}",
    ".head{background:" + config.accent + ";color:#fff;padding:14px 16px;",
    "display:flex;align-items:center;justify-content:space-between}",
    ".head strong{font-size:15px;font-weight:600}",
    ".head button{background:transparent;border:0;color:#fff;cursor:pointer;",
    "font-size:22px;line-height:1;padding:0 4px;opacity:.85}",
    ".head button:hover{opacity:1}",
    ".log{flex:1;overflow-y:auto;padding:16px;background:#f7f7f6;",
    "display:flex;flex-direction:column;gap:10px}",
    ".msg{max-width:82%;padding:10px 13px;border-radius:13px;font-size:14.5px;",
    "line-height:1.5;white-space:pre-wrap;word-wrap:break-word}",
    ".msg.bot{background:#fff;color:#1c1c1c;align-self:flex-start;",
    "border:1px solid #e6e6e3;border-bottom-left-radius:4px}",
    ".msg.me{background:" + config.accent + ";color:#fff;align-self:flex-end;",
    "border-bottom-right-radius:4px}",
    ".dots{align-self:flex-start;padding:12px 14px;background:#fff;",
    "border:1px solid #e6e6e3;border-radius:13px;display:flex;gap:4px}",
    ".dots i{width:6px;height:6px;border-radius:50%;background:#b4b4ae;",
    "animation:b 1.2s infinite}",
    ".dots i:nth-child(2){animation-delay:.18s}",
    ".dots i:nth-child(3){animation-delay:.36s}",
    "@keyframes b{0%,60%,100%{opacity:.3}30%{opacity:1}}",
    ".foot{display:flex;gap:8px;padding:12px;background:#fff;border-top:1px solid #ececea}",
    ".foot input{flex:1;border:1px solid #dcdcd8;border-radius:9px;padding:10px 12px;",
    "font-size:14.5px;font-family:inherit;outline:none;color:#1c1c1c;background:#fff}",
    ".foot input:focus{border-color:" + config.accent + "}",
    ".foot button{border:0;border-radius:9px;padding:0 15px;cursor:pointer;",
    "background:" + config.accent + ";color:#fff;font-size:14.5px;font-weight:500}",
    ".foot button:disabled{opacity:.45;cursor:default}",
    ".by{text-align:center;font-size:10.5px;padding:0 0 8px;background:#fff;color:#9a9a94}",
    ".by a{color:#9a9a94;text-decoration:none}",
    ".by a:hover{text-decoration:underline}",
    "@media(max-width:420px){.panel{width:calc(100vw - 24px);margin:0 12px 12px;",
    "height:calc(100vh - 90px)}.launcher{margin:0 12px 12px}}",
  ].join("");

  var wrap = document.createElement("div");
  wrap.innerHTML = [
    '<div class="panel" part="panel" role="dialog" aria-label="Chat">',
    '<div class="head"><strong></strong>',
    '<button type="button" aria-label="Close chat">&times;</button></div>',
    '<div class="log" aria-live="polite"></div>',
    '<form class="foot">',
    '<input type="text" autocomplete="off" placeholder="Write a message..." aria-label="Your message">',
    '<button type="submit">Send</button>',
    "</form>",
    '<div class="by">Powered by <a href="https://wrenreply.com" target="_blank" rel="noopener noreferrer">WrenReply</a></div>',
    "</div>",
    '<button class="launcher" type="button" aria-label="Open chat">',
    '<svg viewBox="0 0 24 24"><path d="M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2z"/></svg>',
    "</button>",
  ].join("");

  root.appendChild(style);
  root.appendChild(wrap);

  var panel = root.querySelector(".panel");
  var launcher = root.querySelector(".launcher");
  var closeBtn = root.querySelector(".head button");
  var log = root.querySelector(".log");
  var form = root.querySelector(".foot");
  var input = root.querySelector(".foot input");
  var sendBtn = root.querySelector(".foot button");
  root.querySelector(".head strong").textContent = config.name;

  function append(text, mine) {
    var el = document.createElement("div");
    el.className = "msg " + (mine ? "me" : "bot");
    el.textContent = text; // textContent, never innerHTML: the reply is untrusted.
    log.appendChild(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }

  function showTyping() {
    var el = document.createElement("div");
    el.className = "dots";
    el.innerHTML = "<i></i><i></i><i></i>";
    log.appendChild(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }

  function open() {
    panel.classList.add("open");
    launcher.style.display = "none";
    if (!opened) {
      opened = true;
      append(config.greeting, false);
    }
    setTimeout(function () { input.focus(); }, 60);
  }

  function close() {
    panel.classList.remove("open");
    launcher.style.display = "flex";
  }

  launcher.addEventListener("click", open);
  closeBtn.addEventListener("click", close);
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && panel.classList.contains("open")) close();
  });

  // Any element on the host page marked data-wren-open becomes a chat opener,
  // so a "Chat with us" button anywhere on the site can launch the widget
  // without the site owner writing a line of JavaScript.
  document.addEventListener("click", function (event) {
    var target = event.target;
    while (target && target !== document) {
      if (target.hasAttribute && target.hasAttribute("data-wren-open")) {
        event.preventDefault();
        open();
        return;
      }
      target = target.parentNode;
    }
  });

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var text = input.value.trim();
    if (!text || busy) return;

    input.value = "";
    append(text, true);

    busy = true;
    sendBtn.disabled = true;
    var typing = showTyping();

    var payload = {
      widget_key: config.key,
      message: text,
      page_url: location.href.slice(0, 500),
    };
    if (conversationId) payload.conversation_id = conversationId;

    fetch(config.api, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    })
      .then(function (response) { return response.json(); })
      .then(function (data) {
        typing.remove();
        if (data && data.conversation_id) conversationId = data.conversation_id;
        append(
          (data && data.reply) ||
            "Sorry, something went wrong. Please try again in a moment.",
          false
        );
      })
      .catch(function () {
        typing.remove();
        append("I could not reach the network just now. Please try again.", false);
      })
      .then(function () {
        busy = false;
        sendBtn.disabled = false;
        input.focus();
      });
  });

  // Attach last, so a failure above never leaves a half-built widget on the page.
  (document.body || document.documentElement).appendChild(host);
})();
