import "dotenv/config";

const BASE_URL = process.env.COURIERMATE_API_BASE_URL;
const API_KEY = process.env.COURIERMATE_API_KEY;

/**
 * Look up a batch of Load Sheet numbers against CourierMate's mobile API
 * (POST /mobile_api/load_sheets), in a single request.
 *
 * This never throws. Any failure — missing config, no internet, a bad
 * response from CourierMate — comes back as { ok: false, records: [] }
 * rather than an exception, so a caller can treat "couldn't look it up"
 * exactly like "no MAWB found for this load sheet": same manual-entry
 * fallback in the UI, which is what keeps offline/dev testing working
 * even with no route to the real API.
 *
 * @param {string[]} loadSheetNumbers
 * @returns {Promise<{
 *   ok: boolean,
 *   records: Array<{ loadSheetNo: string, mawbNo: string, pieces: string|null }>,
 *   error?: string
 * }>}
 */
/**
 * Full detail for one delivery — sender (collection) and recipient
 * (delivery) contact details, against CourierMate's mobile API
 * (GET /mobile_api/delivery/{deliveryNo}). Used by the Event Detail
 * page's clickable delivery-number popup.
 *
 * Never throws — same "ok: false" convention as lookupLoadSheets.
 *
 * @param {string} deliveryNo
 * @returns {Promise<{ ok: boolean, record: object|null, error?: string }>}
 */
export async function getDeliveryDetail(deliveryNo) {
  const no = String(deliveryNo || "").trim();

  if (!no) {
    return { ok: false, record: null, error: "No delivery number given" };
  }

  if (!BASE_URL || !API_KEY) {
    console.warn(
      "COURIERMATE_API_BASE_URL / COURIERMATE_API_KEY not set — skipping delivery lookup"
    );
    return { ok: false, record: null, error: "CourierMate API not configured" };
  }

  try {
    const res = await fetch(
      `${BASE_URL.replace(/\/+$/, "")}/delivery/${encodeURIComponent(no)}`,
      {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${API_KEY}`
        }
      }
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.error("CourierMate delivery lookup HTTP error:", res.status, text);
      return { ok: false, record: null, error: `CourierMate API returned ${res.status}` };
    }

    const data = await res.json();
    const record = Array.isArray(data?.records) ? data.records[0] : null;

    if (!record) {
      return { ok: false, record: null, error: "Delivery not found" };
    }

    return {
      ok: true,
      record: {
        deliveryNo: record.delivery_no,
        status: record.status_name,
        captureDate: record.capture_date,
        deliveryDate: record.delivery_date,
        deliveryTime: record.delivery_time,
        pieces: record.pieces ?? null,
        driverName: record.driver_name,
        loadSheetNo: record.load_sheet_no,
        specialInstr: record.special_instr,
        deliveryComment: record.delivery_comment,
        sender: {
          name: record.col_name,
          accountNo: record.col_account_no,
          address: [
            record.col_addr1,
            record.col_addr2,
            record.col_addr3,
            record.col_addr4,
            record.col_addr5
          ].filter(Boolean).join(", "),
          postalCode: record.col_pc,
          contact: record.col_contact,
          phone: record.col_phone_no,
          cell: record.col_cell_no,
          email: record.col_email
        },
        recipient: {
          name: record.del_name,
          accountNo: record.del_account_no,
          address: [
            record.del_addr1,
            record.del_addr2,
            record.del_addr3,
            record.del_addr4,
            record.del_addr5
          ].filter(Boolean).join(", "),
          postalCode: record.del_pc,
          contact: record.del_contact,
          phone: record.del_phone_no,
          cell: record.del_cell_no,
          email: record.del_email
        }
      }
    };
  } catch (err) {
    console.error("CourierMate delivery lookup failed:", err.message);
    return { ok: false, record: null, error: "Could not reach CourierMate API" };
  }
}

export async function lookupLoadSheets(loadSheetNumbers) {
  const numbers = [...new Set(
    (loadSheetNumbers || []).map(n => String(n).trim()).filter(Boolean)
  )];

  if (!numbers.length) {
    return { ok: true, records: [] };
  }

  if (!BASE_URL || !API_KEY) {
    console.warn(
      "COURIERMATE_API_BASE_URL / COURIERMATE_API_KEY not set — skipping live load sheet lookup"
    );
    return { ok: false, records: [], error: "CourierMate API not configured" };
  }

  try {
    const res = await fetch(`${BASE_URL.replace(/\/+$/, "")}/load_sheets`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${API_KEY}`
      },
      body: JSON.stringify({ load_sheet_nos: numbers.join(",") })
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.error("CourierMate load sheet lookup HTTP error:", res.status, text);
      return { ok: false, records: [], error: `CourierMate API returned ${res.status}` };
    }

    const data = await res.json();
    const records = Array.isArray(data?.records) ? data.records : [];

    return {
      ok: true,
      records: records.map(r => ({
        loadSheetNo: r.load_sheet_no,
        mawbNo: (r.mawb_no || "").trim(),
        pieces: r.pieces ?? null,
        deliveries: Array.isArray(r.deliveries)
          ? r.deliveries.map(d => ({
              deliveryNo: d.delivery_no,
              pieces: d.pieces ?? null,
              customerName: d.customer_name || d.del_name || ""
            }))
          : []
      }))
    };
  } catch (err) {
    console.error("CourierMate load sheet lookup failed:", err.message);
    return { ok: false, records: [], error: "Could not reach CourierMate API" };
  }
}
