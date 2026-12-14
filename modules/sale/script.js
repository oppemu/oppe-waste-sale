function getFullThaiDate(dateString) {
    if (!dateString) return "";
    const parts = dateString.split("-");
    const dateObj = parts.length === 3
        ? new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
        : new Date(dateString);
    if (Number.isNaN(dateObj.getTime())) return "";
    const months = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
    return `${dateObj.getDate()} ${months[dateObj.getMonth()]} พ.ศ. ${dateObj.getFullYear() + 543}`;
}

async function compressImageToUnder1MB(file, maxBytes = 1024 * 1024) {
    const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });

    const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = dataUrl;
    });

    const maxDim = 1600;
    let scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    let quality = 0.82;
    let blob = null;

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");

    for (let i = 0; i < 8; i++) {
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
        if (blob && blob.size <= maxBytes) break;

        if (quality > 0.35) {
            quality -= 0.1;
        } else {
            scale *= 0.8;
        }
    }

    const base64 = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(",")[1]);
        r.onerror = reject;
        r.readAsDataURL(blob);
    });

    return {
        fileName: file.name.replace(/\.[^.]+$/, "") + ".jpg",
        mimeType: "image/jpeg",
        base64,
        sizeKB: Math.round((blob ? blob.size : 0) / 1024)
    };
}

document.addEventListener("DOMContentLoaded", () => {
    const staffList = (typeof CONFIG !== "undefined" && Array.isArray(CONFIG.STAFF_LIST))
        ? CONFIG.STAFF_LIST
        : [];
    const maxImageBytes = (typeof CONFIG !== "undefined" && CONFIG.MAX_IMAGE_BYTES)
        ? CONFIG.MAX_IMAGE_BYTES
        : 1024 * 1024;

    const dateInput = document.getElementById("date");
    dateInput.valueAsDate = new Date();

    const form = document.getElementById("salesForm");
    const submitBtn = document.getElementById("submitBtn");
    const successPopup = document.getElementById("successPopup");

    const recorderInput = document.getElementById("recorder");
    const autocompleteList = document.getElementById("autocompleteList");

    const totalWeightGroup = document.getElementById("totalWeightGroup");
    const totalWeightInput = document.getElementById("totalWeight");
    const priceInput = document.getElementById("price");

    const bagSizeInput = document.getElementById("bagSize");
    const bagSizePopup = document.getElementById("bagSizePopup");
    const confirmBagSizeBtn = document.getElementById("confirmBagSizeBtn");
    const bagOptions = bagSizePopup.querySelectorAll(".bag-option");

    const receiptImageInput = document.getElementById("receiptImage");
    const fileNameDisplay = document.getElementById("fileNameDisplay");
    const imageStatusEl = document.getElementById("imageStatus");

    let compressedPhoto = null;
    let submitDelayTimer = null;

    let sheetPayloadData = {
        fertilizerType: "",
        fertilizerForm: "",
        bagSizeLabel: "",
        bagCount: 0,
        totalWeight: 0,
        volumeLiters: 0,
        price: 0
    };

    const ITEM_META = {
        "pellet-unbagged": {
            type: "ฮิวมัส",
            form: "เม็ด",
            bagLabel: "ไม่ใส่ถุง",
            unitType: "kg",
            kgPerUnit: 1,
            pricePerUnit: 30
        },
        "pellet-2kg": {
            type: "ฮิวมัส",
            form: "เม็ด",
            bagLabel: "ถุง 2 กก.",
            unitType: "bag",
            kgPerUnit: 2,
            pricePerUnit: 60
        },
        "powder-unbagged": {
            type: "ฮิวมัส",
            form: "ผง",
            bagLabel: "ไม่ใส่ถุง",
            unitType: "kg",
            kgPerUnit: 1,
            pricePerUnit: 7
        },
        "powder-bagged-weighed": {
            type: "ฮิวมัส",
            form: "ผง",
            bagLabel: "ไม่ใส่ถุง",
            unitType: "kg",
            kgPerUnit: 1,
            pricePerUnit: 8
        },
        "powder-small": {
            type: "ฮิวมัส",
            form: "ผง",
            bagLabel: "เล็ก",
            unitType: "bag",
            kgPerUnit: 4,
            pricePerUnit: 32
        },
        "powder-large": {
            type: "ฮิวมัส",
            form: "ผง",
            bagLabel: "ใหญ่",
            unitType: "bag",
            kgPerUnit: 10,
            pricePerUnit: 80
        },
        "liquid": {
            type: "น้ำหมักชีวภาพ",
            form: "",
            bagLabel: "ไม่ระบุ",
            unitType: "liter",
            kgPerUnit: 0,
            pricePerUnit: 5
        }
    };

    function autoCalculate(source) {
        let calcWeight = 0;
        let calcVolume = 0;
        let calcBags = 0;
        let calcPrice = 0;
        let solidSelected = false;
        let liquidSelected = false;

        const types = [];
        const forms = [];
        const bagLabels = [];

        bagOptions.forEach((option) => {
            const cb = option.querySelector('input[type="checkbox"]');
            const qtyInput = option.querySelector(".bag-qty");
            if (!cb || !cb.checked) return;

            const key = option.getAttribute("data-type");
            const meta = ITEM_META[key];
            if (!meta) return;

            if (key === "liquid") liquidSelected = true;
            else solidSelected = true;

            if (meta.type && !types.includes(meta.type)) types.push(meta.type);
            if (meta.form && !forms.includes(meta.form)) forms.push(meta.form);
            if (meta.bagLabel && !bagLabels.includes(meta.bagLabel)) bagLabels.push(meta.bagLabel);

            const qty = parseFloat(qtyInput.value) || 0;
            if (qty > 0) {
                calcPrice += qty * meta.pricePerUnit;
                if (meta.unitType === "bag") {
                    calcBags += qty;
                    calcWeight += qty * meta.kgPerUnit;
                } else if (meta.unitType === "kg") {
                    calcWeight += qty * meta.kgPerUnit;
                } else if (meta.unitType === "liter") {
                    calcVolume += qty;
                }
            }
        });

        if (source === "popup") {
            totalWeightInput.value = calcWeight > 0 ? calcWeight.toFixed(2) : "";
            priceInput.value = calcPrice > 0 ? calcPrice.toFixed(2) : "";
        }

        if (liquidSelected && !solidSelected) {
            totalWeightGroup.style.display = "none";
            totalWeightInput.value = "";
        } else {
            totalWeightGroup.style.display = "block";
        }

        const finalWeight = parseFloat(totalWeightInput.value);
        sheetPayloadData = {
            fertilizerType: types.join(", "),
            fertilizerForm: forms.join(", "),
            bagSizeLabel: bagLabels.join(", "),
            bagCount: calcBags,
            totalWeight: !Number.isNaN(finalWeight) ? finalWeight : calcWeight,
            volumeLiters: calcVolume,
            price: parseFloat(priceInput.value) || calcPrice
        };
    }

    totalWeightInput.addEventListener("input", () => {
        sheetPayloadData.totalWeight = parseFloat(totalWeightInput.value) || 0;
    });
    priceInput.addEventListener("input", () => {
        sheetPayloadData.price = parseFloat(priceInput.value) || 0;
    });

    function renderStaffMatches(queryText) {
        const q = (queryText || "").trim();
        const matches = q
            ? staffList.filter((name) => {
                const withoutPrefix = name.replace(/^(นาย|นางสาว|นาง)/, "");
                return name.startsWith(q) || withoutPrefix.startsWith(q);
            })
            : staffList;

        autocompleteList.innerHTML = "";
        if (!matches.length) {
            autocompleteList.classList.add("hidden");
            return;
        }

        matches.forEach((name) => {
            const item = document.createElement("div");
            item.className = "autocomplete-item";
            item.textContent = name;
            item.addEventListener("mousedown", (e) => {
                e.preventDefault();
                recorderInput.value = name;
                autocompleteList.classList.add("hidden");
            });
            autocompleteList.appendChild(item);
        });
        autocompleteList.classList.remove("hidden");
    }

    recorderInput.addEventListener("focus", () => renderStaffMatches(recorderInput.value));
    recorderInput.addEventListener("input", function () {
        renderStaffMatches(this.value);
    });

    document.addEventListener("click", (e) => {
        if (!recorderInput.contains(e.target) && !autocompleteList.contains(e.target)) {
            autocompleteList.classList.add("hidden");
        }
    });

    bagSizeInput.addEventListener("click", () => bagSizePopup.classList.remove("hidden"));
    bagSizePopup.addEventListener("click", (e) => {
        if (e.target === bagSizePopup) bagSizePopup.classList.add("hidden");
    });

    bagOptions.forEach((option) => {
        const checkbox = option.querySelector('input[type="checkbox"]');
        const qtyInput = option.querySelector(".bag-qty");

        checkbox.addEventListener("change", () => {
            if (checkbox.checked) {
                qtyInput.classList.remove("hidden");
                qtyInput.focus();
            } else {
                qtyInput.classList.add("hidden");
                qtyInput.value = "";
                autoCalculate("popup");
            }
        });

        qtyInput.addEventListener("input", () => autoCalculate("popup"));
    });

    confirmBagSizeBtn.addEventListener("click", () => {
        const selectedSizes = [];
        bagOptions.forEach((option) => {
            const cb = option.querySelector('input[type="checkbox"]');
            const qty = option.querySelector(".bag-qty");
            if (cb.checked) {
                let text = cb.value;
                if (qty.value && parseFloat(qty.value) > 0) {
                    const type = option.getAttribute("data-type");
                    const unit = (type.includes("2kg") || type === "powder-small" || type === "powder-large")
                        ? "ถุง"
                        : (type === "liquid" ? "ลิตร" : "กก.");
                    text += ` (${qty.value} ${unit})`;
                }
                selectedSizes.push(text);
            }
        });
        bagSizeInput.value = selectedSizes.join(", ");
        bagSizePopup.classList.add("hidden");
        autoCalculate("popup");
    });

    receiptImageInput.addEventListener("change", async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) {
            compressedPhoto = null;
            fileNameDisplay.textContent = "ไม่ได้เลือกไฟล์ใด";
            imageStatusEl.textContent = "";
            return;
        }
        fileNameDisplay.textContent = file.name;
        imageStatusEl.textContent = "กำลังเตรียมรูปภาพ...";
        compressedPhoto = await compressImageToUnder1MB(file, maxImageBytes);
        imageStatusEl.textContent = `แนบแล้ว: ${compressedPhoto.fileName} (${compressedPhoto.sizeKB} KB)`;
    });

    const cachedRecorder = localStorage.getItem("cached_sales_recorder");
    recorderInput.value = cachedRecorder || (staffList[0] || "");

    form.addEventListener("submit", (e) => {
        e.preventDefault();
        if (submitBtn.disabled) return;

        autoCalculate("submit");

        submitBtn.disabled = true;
        submitBtn.textContent = "กำลังส่ง...";

        const recorderVal = recorderInput.value.trim();
        if (recorderVal) {
            localStorage.setItem("cached_sales_recorder", recorderVal);
        }

        const payload = new URLSearchParams();
        payload.append("date", getFullThaiDate(dateInput.value));
        payload.append("recorder", recorderVal);
        payload.append("fertilizerType", sheetPayloadData.fertilizerType);
        payload.append("fertilizerForm", sheetPayloadData.fertilizerForm);
        payload.append("bagSizeLabel", sheetPayloadData.bagSizeLabel);
        payload.append("bagCount", String(sheetPayloadData.bagCount));
        payload.append("totalWeight", String(sheetPayloadData.totalWeight));
        payload.append("volumeLiters", String(sheetPayloadData.volumeLiters));
        payload.append("price", String(sheetPayloadData.price));

        if (compressedPhoto && compressedPhoto.base64) {
            payload.append("imageName", compressedPhoto.fileName);
            payload.append("mimeType", compressedPhoto.mimeType);
            payload.append("imageBase64", compressedPhoto.base64);
        }

        if (typeof CONFIG !== "undefined" && CONFIG.WEB_APP_URL && CONFIG.WEB_APP_URL !== "ใส่_URL_ของ_APPS_SCRIPT_ที่นี่") {
            fetch(CONFIG.WEB_APP_URL, {
                method: "POST",
                body: payload,
                mode: "no-cors"
            }).catch((err) => console.error("Background send error:", err));
        }

        if (submitDelayTimer) clearTimeout(submitDelayTimer);
        submitDelayTimer = setTimeout(() => {
            submitBtn.textContent = "บันทึกแล้ว";
            successPopup.classList.remove("hidden");
        }, 3000);
    });

    successPopup.addEventListener("click", function (e) {
        if (e.target === successPopup || e.target.closest(".popup-content")) {
            successPopup.classList.add("hidden");
            form.reset();

            compressedPhoto = null;
            fileNameDisplay.textContent = "ไม่ได้เลือกไฟล์ใด";
            imageStatusEl.textContent = "";
            sheetPayloadData = {
                fertilizerType: "",
                fertilizerForm: "",
                bagSizeLabel: "",
                bagCount: 0,
                totalWeight: 0,
                volumeLiters: 0,
                price: 0
            };

            bagOptions.forEach((option) => {
                const cb = option.querySelector('input[type="checkbox"]');
                const qty = option.querySelector(".bag-qty");
                cb.checked = false;
                qty.value = "";
                qty.classList.add("hidden");
            });
            bagSizeInput.value = "";

            autocompleteList.classList.add("hidden");
            dateInput.valueAsDate = new Date();
            totalWeightGroup.style.display = "block";

            const savedName = localStorage.getItem("cached_sales_recorder");
            recorderInput.value = savedName || (staffList[0] || "");

            submitBtn.disabled = false;
            submitBtn.textContent = "บันทึกข้อมูล";
            window.scrollTo({ top: 0, behavior: "smooth" });
        }
    });
});