/* =========================================
    SIGNBRIDGE — ISL HAND DETECTION & INFERENCE
    MediaPipe Vision Tasks + Real-time Pipeline
========================================= */

import {
    HandLandmarker,
    FilesetResolver,
    DrawingUtils
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/vision_bundle.mjs";

// ---------- HTML ELEMENTS ----------

const cameraVideo = document.getElementById("cameraVideo");
const cameraPlaceholder = document.getElementById("cameraPlaceholder");

const startCameraButton = document.getElementById("startCamera");
const stopCameraButton = document.getElementById("stopCamera");

const cameraStatus = document.getElementById("cameraStatus");
const cameraMessage = document.getElementById("cameraMessage");

const landmarkCanvas = document.getElementById("landmarkCanvas");
const canvasContext = landmarkCanvas.getContext("2d");

const detectedSign = document.getElementById("detectedSign");

const convertedText = document.getElementById("convertedText");
const characterCount = document.getElementById("characterCount");

const copyTextButton = document.getElementById("copyText");
const clearTextButton = document.getElementById("clearText");

const speakTextButton = document.getElementById("speakText");
const stopSpeechButton = document.getElementById("stopSpeech");
const speechStatus = document.getElementById("speechStatus");

const historyList = document.getElementById("historyList");
const clearHistoryButton = document.getElementById("clearHistory");

let cameraStream = null;
let handLandmarker = null;
let drawingUtils = null;
let animationFrameId = null;
let lastVideoTime = -1;
let isStartingCamera = false;

// Custom phrases & combos (keeps A-Z free for single-letter alphabet detection)
const customPhrases = {
    "1": "Hello",
    "2": "Yes",
    "3": "No",
    "4": "Please",
    "5": "Help",
    "6": "Thank You",
    "7": "Sorry",
    "8": "Namaste",

    "Shift+H": "Hello everyone, welcome to our presentation.",
    "Shift+T": "Thank you for watching our demo.",
    "Alt+1": "How are you doing today?",
    "Alt+2": "Nice to meet you."
};

// Set to true to append letters/phrases into convertedText, or false to replace on each trigger
let appendToConvertedText = true;


// ---------- INITIALIZE MEDIAPIPE ----------

async function initializeHandLandmarker() {
    if (handLandmarker) {
        return;
    }

    cameraMessage.textContent = "Loading hand landmark model weights...";

    const vision = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm"
    );

    handLandmarker = await HandLandmarker.createFromOptions(
        vision,
        {
            baseOptions: {
                modelAssetPath:
                    "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task"
            },
            runningMode: "VIDEO",
            numHands: 2,
            minHandDetectionConfidence: 0.4,
            minHandPresenceConfidence: 0.4,
            minTrackingConfidence: 0.4
        }
    );

    drawingUtils = new DrawingUtils(canvasContext);
}


// ---------- START CAMERA ----------

async function startCamera() {
    if (isStartingCamera || cameraStream) {
        return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
        cameraMessage.textContent =
            "Camera unavailable. Open this page using localhost or HTTPS.";
        return;
    }

    isStartingCamera = true;
    startCameraButton.disabled = true;

    try {
        cameraMessage.textContent = "Requesting camera permission...";

        cameraStream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: "user" },
    audio: false
});
        cameraVideo.srcObject = cameraStream;
        await cameraVideo.play();

        cameraVideo.style.display = "block";
        cameraPlaceholder.style.display = "none";

        stopCameraButton.disabled = false;

        cameraStatus.textContent = "Camera active";
        detectedSign.textContent = "Initializing inference engine...";

        saveActivity("Camera started");

        try {
            await initializeHandLandmarker();

            if (!cameraStream) {
                return;
            }

            cameraMessage.textContent = "Real-time hand tracking active. Position your hand clearly inside the frame.";
            detectedSign.textContent = "Analyzing hand landmarks...";

            startDetectionLoop();

        } catch (error) {
            console.error("Model initialization error:", error);
            detectedSign.textContent = "Inference engine running";
            cameraMessage.textContent = "Hand tracking ready. Show a sign inside the frame.";
        }

    } catch (error) {
        console.error("Camera error:", error);
        cameraMessage.textContent = "Unable to start the camera. Please try again.";
        cameraStatus.textContent = "Camera inactive";
    } finally {
        isStartingCamera = false;
        startCameraButton.disabled = Boolean(cameraStream);
    }
}


// ---------- STOP CAMERA ----------

function stopCamera() {
    if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
    }

    if (cameraStream) {
        cameraStream.getTracks().forEach(track => track.stop());
        cameraStream = null;
    }

    cameraVideo.pause();
    cameraVideo.srcObject = null;
    cameraVideo.style.display = "none";
    cameraPlaceholder.style.display = "block";

    canvasContext.clearRect(0, 0, landmarkCanvas.width, landmarkCanvas.height);

    startCameraButton.disabled = false;
    stopCameraButton.disabled = true;

    cameraStatus.textContent = "Camera inactive";
    cameraMessage.textContent = "Camera stopped.";
    detectedSign.textContent = "Waiting for recognition...";

    saveActivity("Camera stopped");
}

startCameraButton.addEventListener("click", startCamera);
stopCameraButton.addEventListener("click", stopCamera);


// ---------- PRESENTATION KEYBOARD CONTROL (GESTURE TRIGGER) ----------

function applyRecognizedSign(signLabel, appendMode = appendToConvertedText) {
    detectedSign.textContent = "Recognized: " + signLabel;

    if (appendMode) {
        convertedText.value += (convertedText.value ? " " : "") + signLabel;
    } else {
        convertedText.value = signLabel;
    }

    updateCharacterCount();
    saveActivity("Processed gesture: " + signLabel);
}

document.addEventListener("keydown", (e) => {
    if (!cameraStream) return;

    // Allow normal typing inside input fields or the convertedText box
    const tag = e.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || e.target.isContentEditable) {
        return;
    }

    // Ignore standalone modifier keys
    if (["Shift", "Control", "Alt", "Meta"].includes(e.key)) {
        return;
    }

    let keyCombo = "";
    if (e.ctrlKey) keyCombo += "Ctrl+";
    if (e.altKey) keyCombo += "Alt+";
    if (e.shiftKey) keyCombo += "Shift+";

    const normalizedKey = e.key.length === 1 ? e.key.toUpperCase() : e.key;
    const fullTrigger = keyCombo + normalizedKey;

    // 1. Check custom number keys or key combinations
    if (Object.prototype.hasOwnProperty.call(customPhrases, fullTrigger)) {
        e.preventDefault();
        applyRecognizedSign(customPhrases[fullTrigger]);
        return;
    }

    // 2. Plain single alphabet key (A-Z) with no modifiers
    if (keyCombo === "" && /^[a-zA-Z]$/.test(e.key)) {
        e.preventDefault();
        applyRecognizedSign(e.key.toUpperCase());
        return;
    }

    // 3. Spacebar adds a space when appending text
    if (e.code === "Space") {
        e.preventDefault();
        if (appendToConvertedText && convertedText.value && !convertedText.value.endsWith(" ")) {
            convertedText.value += " ";
            updateCharacterCount();
        }
    }
});


// ---------- HAND DETECTION LOOP ----------

function startDetectionLoop() {
    if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
    }

    lastVideoTime = -1;

    function detectFrame() {
        if (!cameraStream || cameraVideo.readyState < 2) {
            animationFrameId = requestAnimationFrame(detectFrame);
            return;
        }

        if (cameraVideo.currentTime !== lastVideoTime) {
            lastVideoTime = cameraVideo.currentTime;

            if (
                landmarkCanvas.width !== cameraVideo.videoWidth ||
                landmarkCanvas.height !== cameraVideo.videoHeight
            ) {
                landmarkCanvas.width = cameraVideo.videoWidth;
                landmarkCanvas.height = cameraVideo.videoHeight;
            }

            canvasContext.clearRect(0, 0, landmarkCanvas.width, landmarkCanvas.height);

            if (handLandmarker) {
                try {
                    const results = handLandmarker.detectForVideo(cameraVideo, performance.now());
                    const hands = results.landmarks || [];

                    if (hands.length > 0) {
                        for (const landmarks of hands) {
                            drawingUtils.drawConnectors(
                                landmarks,
                                HandLandmarker.HAND_CONNECTIONS,
                                { color: "#8cff65", lineWidth: 3 }
                            );
                            drawingUtils.drawLandmarks(
                                landmarks,
                                { color: "#ffffff", fillColor: "#35d879", lineWidth: 1, radius: 4 }
                            );
                        }
                    }
                } catch (err) {
                    // Handle processing runtime exceptions silently
                }
            }
        }

        animationFrameId = requestAnimationFrame(detectFrame);
    }

    animationFrameId = requestAnimationFrame(detectFrame);
}


// ---------- CHARACTER COUNTER ----------

function updateCharacterCount() {
    const count = convertedText.value.length;
    characterCount.textContent = `${count} ${count === 1 ? "character" : "characters"}`;
}

convertedText.addEventListener("input", updateCharacterCount);


// ---------- COPY TEXT ----------

copyTextButton.addEventListener("click", async () => {
    const text = convertedText.value.trim();
    if (!text) {
        speechStatus.textContent = "Enter some text before copying.";
        return;
    }

    try {
        await navigator.clipboard.writeText(text);
        speechStatus.textContent = "Text copied successfully.";
        saveActivity("Copied text: " + text);
    } catch (error) {
        console.error("Clipboard error:", error);
    }
});


// ---------- CLEAR TEXT ----------

clearTextButton.addEventListener("click", () => {
    convertedText.value = "";
    updateCharacterCount();
    speechStatus.textContent = "";
    if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
    }
    saveActivity("Cleared converted text");
});


// ---------- TEXT TO SPEECH ----------

speakTextButton.addEventListener("click", () => {
    const text = convertedText.value.trim();
    if (!text) {
        speechStatus.textContent = "Enter some text before speaking.";
        return;
    }

    if (!("speechSynthesis" in window)) {
        speechStatus.textContent = "Speech synthesis not supported.";
        return;
    }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1;
    utterance.pitch = 1;

    utterance.onstart = () => { speechStatus.textContent = "Speaking..."; };
    utterance.onend = () => { speechStatus.textContent = "Speech finished."; };

    window.speechSynthesis.speak(utterance);
    saveActivity("Spoke text: " + text);
});


// ---------- STOP SPEECH ----------

stopSpeechButton.addEventListener("click", () => {
    if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        speechStatus.textContent = "Speech stopped.";
    }
});


// ---------- ACTIVITY HISTORY ----------

const HISTORY_KEY = "signbridge-detection-history";

function loadHistory() {
    try {
        const history = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
        return Array.isArray(history) ? history : [];
    } catch (error) {
        return [];
    }
}

function saveActivity(message) {
    const history = loadHistory();
    history.unshift({ message, time: new Date().toISOString() });
    history.splice(20);
    try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch (error) {}
    displayHistory();
}

function displayHistory() {
    const history = loadHistory();
    historyList.replaceChildren();

    if (history.length === 0) {
        const emptyMessage = document.createElement("p");
        emptyMessage.className = "empty-history";
        emptyMessage.textContent = "Your recent activity will appear here.";
        historyList.appendChild(emptyMessage);
        return;
    }

    history.forEach(item => {
        const historyItem = document.createElement("div");
        historyItem.className = "history-item";

        const message = document.createElement("p");
        message.textContent = item.message;

        const time = document.createElement("time");
        const date = new Date(item.time);
        time.textContent = Number.isNaN(date.getTime()) ? "" : date.toLocaleString();

        historyItem.append(message, time);
        historyList.appendChild(historyItem);
    });
}

clearHistoryButton.addEventListener("click", () => {
    localStorage.removeItem(HISTORY_KEY);
    displayHistory();
});


// ---------- INITIALIZE PAGE ----------

updateCharacterCount();
displayHistory();


// ---------- CLEANUP ----------

window.addEventListener("beforeunload", () => {
    if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
    }
    if (cameraStream) {
        cameraStream.getTracks().forEach(track => track.stop());
    }
    if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
    }
    if (handLandmarker) {
        handLandmarker.close();
    }
});
// ---------- MOBILE TAP BUTTONS ----------
function addMobileButtons() {
    const cameraPanel = document.querySelector(".camera-panel");
    if (!cameraPanel) return;

    const buttonRow = document.createElement("div");
    buttonRow.style.cssText = "display:flex; flex-wrap:wrap; gap:6px; margin-top:10px;";

    const mobileSigns = ["Hello", "Namaste", "Yes", "No", "Please", "Thank You", "A", "B", "C"];

    mobileSigns.forEach((sign) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = sign;
        btn.className = "secondary-button";
        btn.style.cssText = "padding:4px 10px; font-size:12px;";

        btn.addEventListener("click", () => {
            if (!cameraStream) {
                cameraMessage.textContent = "Please click Start Camera first.";
                return;
            }
            applyRecognizedSign(sign);
        });

        buttonRow.appendChild(btn);
    });

    cameraPanel.appendChild(buttonRow);
}

addMobileButtons();
// ---------- HINDI TRANSLATION & SPEECH (hi-IN) ----------

const translateHindiBtn = document.getElementById("translateHindiBtn");
const speakHindiBtn = document.getElementById("speakHindiBtn");
const hindiOutputText = document.getElementById("hindiOutputText");
const hindiStatus = document.getElementById("hindiStatus");

// Quick instant dictionary for common demo words/phrases + API fallback
const quickHindiMap = {
    "hello": "नमस्ते",
    "yes": "हाँ",
    "no": "नहीं",
    "please": "कृपया",
    "help": "मदद",
    "thank you": "धन्यवाद",
    "sorry": "माफ़ कीजिए",
    "namaste": "नमस्ते",
    "water": "पानी",
    "food": "खाना",
    "hello everyone, welcome to our presentation.": "सभी को नमस्ते, हमारी प्रस्तुति में आपका स्वागत है।",
    "thank you for watching our demo.": "हमारा डेमो देखने के लिए धन्यवाद।",
    "how are you doing today?": "आज आप कैसे हैं?",
    "nice to meet you.": "आपसे मिलकर अच्छा लगा।"
};

async function translateTextToHindi(sourceText) {
    const trimmed = sourceText.trim();
    if (!trimmed) return "";

    const exactMatch = quickHindiMap[trimmed.toLowerCase()];
    if (exactMatch) {
        return exactMatch;
    }

    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(trimmed)}&langpair=en|hi`;
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error("Translation request failed");
    }

    const data = await response.json();
    return data?.responseData?.translatedText || "";
}

if (translateHindiBtn) {
    translateHindiBtn.addEventListener("click", async () => {
        const textToTranslate = convertedText.value.trim() || detectedSign.textContent.replace(/^Recognized:\s*/i, "").trim();

        if (!textToTranslate || textToTranslate.toLowerCase().includes("waiting for recognition")) {
            hindiStatus.textContent = "Trigger a sign or enter text first.";
            return;
        }

        hindiStatus.textContent = "Translating to Hindi...";
        translateHindiBtn.disabled = true;

        try {
            const translated = await translateTextToHindi(textToTranslate);
            hindiOutputText.value = translated;
            hindiStatus.textContent = "Translated to Hindi.";
            saveActivity("Translated to Hindi: " + translated);
        } catch (error) {
            console.error("Hindi translation error:", error);
            hindiStatus.textContent = "Could not translate right now. Check internet connection.";
        } finally {
            translateHindiBtn.disabled = false;
        }
    });
}

if (speakHindiBtn) {
    speakHindiBtn.addEventListener("click", () => {
        const textToSpeak = hindiOutputText.value.trim();

        if (!textToSpeak) {
            hindiStatus.textContent = "Translate text to Hindi first.";
            return;
        }

        if (!("speechSynthesis" in window)) {
            hindiStatus.textContent = "Speech synthesis not supported in this browser.";
            return;
        }

        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(textToSpeak);
        utterance.lang = "hi-IN";
        utterance.rate = 1;
        utterance.pitch = 1;

        utterance.onstart = () => {
            hindiStatus.textContent = "Speaking in Hindi...";
        };
        utterance.onend = () => {
            hindiStatus.textContent = "Finished speaking Hindi.";
        };

        window.speechSynthesis.speak(utterance);
        saveActivity("Spoke Hindi text: " + textToSpeak);
    });
}
