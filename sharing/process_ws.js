if (window.machineNumer && window.machineNumer > 0 && window.machineNumer < 5) {
    // console.log(`Mã máy hiện tại: ${window.machineName}`);
} else {
    throw new Error("Dừng hệ thống do thiếu số máy hợp lệ.");
}

import { initWS, sendWS } from "/ws/ws_client.js";

var plcMap = {};
// {
// D6000: {
// elements: [el1, el2, ...],
// value: 0
// }
// }

function log(msg) {
    if (window.logInfo) {
        window.logInfo(msg);
    }
}

function receiverWS_handle(data) {
    if (!data || !data.type) return;

    switch (data.type) {
        case "live_update":
            handleLiveUpdate(data);
            break;
        case "check_file_result":
            handleCheckFileResult(data);
            break;
        case "pong":
            // handlePong(data);
            break;
        case "ack":
            // handleAck(data);
            break;
        case "status":
            handleStatus(data);
            break;
        case "command":
            // Ignore client echo / outgoing
            break;
        default:
            log("Unknown WS message", data);
            break;
    }
}

// =======================
// Exposed commands
// =======================
window.wsPing = () => sendWS({ type: "ping" });
window.wsStart = () => sendWS({ type: "command", cmd: "start_scan" });
window.wsStop = () => sendWS({ type: "command", cmd: "stop_scan" });
window.processCheckLatestExplanner = () => sendWS({
    type: "command",
    cmd: "check_file",
    filename: "data/csv/explanner.csv"
});

function handleLiveUpdate(data) {
    if (!data || !data.values) return;

    const values = data.values;
    Object.keys(values).forEach(address => {
        const value = values[address];
        const key = address.toUpperCase();

        // FIX: nếu chưa có hoặc chưa có element -> init lại
        if (!plcMap[key] || !plcMap[key].elements?.length) {
            const elements = document.querySelectorAll(`[data-address="${key}"]`);
            plcMap[key] = {
                elements: [...elements],
                value: value
            };
            plcMap[key].elements.forEach(el => {
                updateElementValue(el, value);
            });
        } else {
            const item = plcMap[key];
            if (item.value === value) return;
            item.value = value;
            item.elements.forEach(el => {
                updateElementValue(el, value);
            });
        }
    });
}

function updateElementValue(el, value) {
    if (!el) return;
    if (el.tagName === "INPUT") {
        el.value = value;
    } else {
        el.textContent = value;
    }
}

function initPlcObserver() {
    const observer = new MutationObserver((mutations) => {
        mutations.forEach(m => {
            m.addedNodes.forEach(node => {
                if (!(node instanceof HTMLElement)) return;
                processNode(node);
                node.querySelectorAll?.("[data-address]").forEach(processNode);
            });
        });
    });

    observer.observe(document.body, {
        childList: true,
        subtree: true
    });
}

function processNode(node) {
    const key = node.getAttribute("data-address");
    if (!key) return;
    const addr = key.toUpperCase();
    if (!plcMap[addr]) return;
    const item = plcMap[addr];
    if (!item.elements.includes(node)) {
        item.elements.push(node);
        updateElementValue(node, item.value);
    }
}

function handleStatus(data) {
    const led = document.getElementById("ws_status");
    if (!led) return;
    led.style.animation = "none";

    switch (data.status) {
        case "connected":
            led.style.background = "#00cc44";
            led.style.boxShadow = "0 0 8px #00cc44";
            led.title = "Đã kết nối";
            break;
        case "reconnecting":
            led.style.background = "#ff9900";
            led.style.animation = "blink-orange 1s infinite";
            led.style.boxShadow = "0 0 8px #ff9900";
            led.title = "Đang thử lại";
            break;
        case "closed":
        case "error":
            led.style.background = "#cc0000";
            led.style.animation = "blink-red 1s infinite";
            led.style.boxShadow = "0 0 8px #cc0000";
            led.title = "Kết nối hỏng";
            break;
        default:
            led.style.background = "#777";
            led.style.boxShadow = "0 0 6px rgba(0,0,0,0.5)";
    }
}

function handleCheckFileResult(data) {
    const el = document.getElementById("textFooter");
    if (!el) return;
    if (!data.exists || !data.modified_time) {
        el.textContent = "Chưa tìm thấy 'Explanner'";
        return;
    }
    const [datePart, timePart] = data.modified_time.split(" ");
    const [year, month, day] = datePart.split("-");
    const [hour, minute] = timePart.split(":");
    const formatted = `${hour}:${minute} ${day}/${month}/${year}`;
    el.textContent = `Đã cập nhật 'Explanner' : ${formatted}`;
}

// =======================
// Auto init
// =======================
window.addEventListener("load", () => {
    initWS(receiverWS_handle);
    initPlcObserver();
});
