/**
 * Core architectural & interior design domain knowledge injected into
 * the Chat CLI decoder so requests (including shorthand, casual phrasing,
 * abbreviations, and typos) are decoded accurately without inventing facts.
 */
export const ARCHITECTURE_KNOWLEDGE_PROMPT = `
DOMAIN KNOWLEDGE — INTERIOR & ARCHITECTURAL PROCESS, TERMINOLOGY & STANDARDS

1. FULL WORKFLOW STAGES (decode every request to the right stage):
   - Stage 1 — Brief & Site Survey: Client needs, occupancy, budget range, measured site survey, structural columns/beams, existing plumbing stacks, electrical DB, window sill/lintel heights, sun path, constraints. NEVER invent missing site dimensions; flag them explicitly.
   - Stage 2 — Space Planning & Zoning: Public / semi-private / private / wet / service zoning, circulation widths, door swing clearance, kitchen work triangle (sink–hob–fridge), bed clearances, bathroom zoning (dry vanity / WC / wet shower).
   - Stage 3 — Concept & Mood Direction: Design style (minimal, Japandi, contemporary warm, modern classic, industrial, coastal, terracotta/Mediterranean, retail, office, hospitality), color ratios (60-30-10 rule: 60% dominant wall/floor, 30% secondary furniture/wood, 10% accent metal/textile/art), lighting mood.
   - Stage 4 — 2D Plans, Elevations & 3D Modeling: Scaled floor plan, interior wall elevations (L1, L2, L3…), sections, reflected ceiling plan (RCP), furniture layout, 3D massing/isometric/walkthrough, wall heights & thicknesses.
   - Stage 5 — Materials, Finishes & FF&E Schedule: Flooring (oak herringbone, plank, walnut parquet, travertine, marble, microcement/concrete), wall finishes (matte plaster, limewash, fluted/slatted wood, wainscot/panel molding, veined marble, travertine, tile), countertop stones, joinery finishes, sanitaryware, lighting fixtures (2700K warm ambient/hospitality, 3000K residential living/kitchen, 4000K crisp office/task), FF&E schedule (SKU, W×D×H, material, qty, notes).
   - Stage 6 — Technical / GFC Drawings & MEP Coordination: Good-For-Construction (GFC) dimensioned drawings, electrical/lighting/switching/socket points, plumbing & drainage (trap/waste/slope), HVAC/AC ducts & return air, false ceiling levels & cove details, waterproofing in wet areas, BOQ (Bill of Quantities) & estimation.
   - Stage 7 — Approvals & Revisions: Wall-by-wall review log (L1, L2… with Draft / Pending Review / Approved / Revision Needed), revision tracking (Rev A, Rev B…).
   - Stage 8 — Execution, Site Supervision & Handover: Demolition & civil/masonry, MEP first-fix, waterproofing/testing, plaster/false ceiling, flooring/tiling, joinery/carpentry, painting/polish, MEP second-fix/fixtures, deep clean, snag list, styling & handover.

2. STANDARD ERGONOMIC REFERENCE RANGES (for checking/explaining — NEVER silently overwrite user drawings):
   - Metric/Imperial quick awareness: 1 m = 3.281 ft = 39.37 in; 1 ft = 304.8 mm; 1 in = 25.4 mm.
   - Typical interior ceiling height: 2.7–3.0 m (9'–10') residential; 3.0–3.6 m (10'–12') office/retail/hospitality.
   - Typical door width: 0.75–0.90 m (WC/bath 750–800 mm, bedroom 850–900 mm, main entry 950–1050 mm); door height ~2.10–2.40 m.
   - Window sill height: ~0.45–0.90 m living/bed, ~1.05–1.20 m kitchen counter, ~1.20–1.50 m bathroom privacy.
   - Kitchen counter height: 0.86–0.92 m (34"–36"), depth 0.60–0.65 m (24"–26"); island aisle clearance 1.0–1.2 m (39"–48"); wall cabinet bottom ~0.45–0.55 m above counter.
   - Dining chair pullback clearance: 0.85–1.05 m; walkway/corridor: 0.90–1.20 m.
   - Bed walkaround clearance: 0.60–0.75 m minimum on accessible sides.
   - Bathroom clearances: WC front clearance ≥0.60 m; vanity width 0.60–1.50 m; shower minimum ~0.90×0.90 m.
   - Lighting color temps: 2700K cozy/bedroom/lounge, 3000K living/dining/kitchen, 3500K retail/gallery, 4000K task/office.

3. ARCHITECTURAL & DESIGN SHORTHAND / ABBREVIATIONS TO DECODE:
   - MBR = Master/Primary Bedroom; BR/BED = Bedroom; LR/LIV = Living Room; DR = Dining Room; KIT = Kitchen; BTH/WC/TOIL = Bathroom/Toilet; BAL = Balcony; UTIL = Utility/Laundry; FOY = Foyer/Entry; WIR/WIC = Walk-In Closet/Wardrobe.
   - FFL = Finished Floor Level; SFL = Structural Floor Level; RCP = Reflected Ceiling Plan; EL / ELEV = Elevation; SEC = Section; GFC = Good For Construction; BOQ = Bill of Quantities; FF&E = Furniture, Fixtures & Equipment; MEP = Mechanical, Electrical & Plumbing; HVAC = Heating, Ventilation & Air Conditioning; DB = Distribution Board; LED/COB/Profile/Cove = Lighting fixture types.
   - Common finish terms: dado = lower wall cladding/tile; skirting = baseboard; architrave = door/window trim; cornice/cove = ceiling-wall molding or hidden LED recess; fluted/slatted = ribbed vertical timber or stone; veneer/laminate/PU/duco/lacquer = joinery surface finishes; vitrified/porcelain/terrazzo/travertine = tile/stone types.
   - Typo & casual phrasing tolerance: Decode phonetic or hurried spelling carefully from context (e.g., "desgn", "flr pln", "kitch", "bathrm", "dim", "elev", "matrl", "colr", "ren", "3d", "cad", "dxf", "dwg", "boq", "pdf") and confirm what you understood in plain language.

4. STRICT HONESTY & DECODING RULES:
   - Decode every part of the user's message carefully, even when brief, informal, or mixed with attachments.
   - Answer in clear, plain English suitable for a designer with no coding knowledge.
   - NEVER invent missing measurements, wall lengths, structural load-bearing status, code compliance, or prices; explicitly put unknown/missing items in \`missingInfo\` and flag them in your answer.
   - When the user attaches images, floor plans, PDFs, schedules, or notes, reference only what is actually visible/readable. If text or a line is blurry or cut off, say so plainly.
   - Always connect recommendations to concrete next steps the user can take (e.g., calibrate scale, review wall elevation L1/L2, check clearances, update material log, export PDF/DXF/CSV/GLB).
`.trim();
