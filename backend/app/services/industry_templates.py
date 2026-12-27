"""Extensible industry template configurations (8 initial industries)."""
from __future__ import annotations

from typing import Dict, List
from sqlalchemy.orm import Session

from app.db.models import IndustryTemplate


SYSTEM_TEMPLATES: List[Dict] = [
    {
        "code": "manufacturing",
        "name": "Automotive & Mechanical Manufacturing",
        "description": "Fully configured template for machined, forged, cast, stamped, and fabricated components.",
        "technical_attributes_json": [
            {"key": "material_grade", "label": "Material Grade", "critical": True, "unit": ""},
            {"key": "dimensions", "label": "Dimensions", "critical": True, "unit": "mm"},
            {"key": "tolerance", "label": "Tolerance", "critical": True, "unit": "mm"},
            {"key": "weight", "label": "Unit Weight", "critical": False, "unit": "kg"},
            {"key": "manufacturing_process", "label": "Manufacturing Process", "critical": False, "unit": ""},
            {"key": "heat_treatment", "label": "Heat Treatment", "critical": False, "unit": ""},
            {"key": "surface_treatment", "label": "Surface Treatment / Coating", "critical": True, "unit": ""},
            {"key": "standards_compliance", "label": "Standards Compliance", "critical": False, "unit": ""},
            {"key": "certifications", "label": "Certifications / Test Reports", "critical": False, "unit": ""},
            {"key": "drawing_revision", "label": "Drawing Revision", "critical": True, "unit": ""},
            {"key": "ppap_level", "label": "PPAP Requirements", "critical": False, "unit": ""},
            {"key": "inspection_requirements", "label": "Inspection Requirements", "critical": False, "unit": ""},
            {"key": "tooling_cost", "label": "Tooling / Fixture Cost", "critical": False, "unit": "INR"},
            {"key": "raw_material_cost", "label": "Raw Material Cost", "critical": False, "unit": "INR"},
            {"key": "machining_cost", "label": "Machining Cost", "critical": False, "unit": "INR"},
        ],
        "commercial_attributes_json": [
            {"key": "unit_price", "label": "Unit Price"},
            {"key": "freight_charges", "label": "Freight"},
            {"key": "packaging_charges", "label": "Packaging"},
            {"key": "tax_percentage", "label": "GST / Tax %"},
            {"key": "delivery_lead_time_days", "label": "Manufacturing Lead Time (Days)"},
            {"key": "payment_terms", "label": "Payment Terms"},
            {"key": "warranty_months", "label": "Warranty (Months)"},
            {"key": "moq", "label": "MOQ"},
            {"key": "validity_days", "label": "Quote Validity (Days)"},
        ],
        "default_weights_json": {
            "landed_cost": 40,
            "technical_compliance": 25,
            "delivery": 15,
            "payment_terms": 10,
            "quality": 10,
        },
        "report_sections_json": [
            "executive_summary",
            "cost_breakdown",
            "line_item_comparison",
            "technical_deviations",
            "commercial_terms",
            "supplier_ranking",
            "risks_and_observations",
            "signoff",
        ],
    },
    {
        "code": "electrical_electronics",
        "name": "Electrical & Electronics",
        "description": "PCBs, wire harnesses, switchgear, motors, sensors, and control panels.",
        "technical_attributes_json": [
            {"key": "voltage_rating", "label": "Voltage Rating", "critical": True, "unit": "V"},
            {"key": "current_rating", "label": "Current Rating", "critical": True, "unit": "A"},
            {"key": "ip_rating", "label": "IP Rating", "critical": True, "unit": ""},
            {"key": "rohs_compliance", "label": "RoHS / REACH Compliance", "critical": True, "unit": ""},
            {"key": "certifications", "label": "UL / CE / BIS Certifications", "critical": True, "unit": ""},
            {"key": "part_number", "label": "MPN / Make", "critical": False, "unit": ""},
            {"key": "operating_temp", "label": "Operating Temp Range", "critical": False, "unit": "°C"},
        ],
        "commercial_attributes_json": [
            {"key": "unit_price", "label": "Unit Price"},
            {"key": "freight_charges", "label": "Freight & Handling"},
            {"key": "packaging_charges", "label": "ESD Packaging"},
            {"key": "delivery_lead_time_days", "label": "Lead Time (Days)"},
            {"key": "payment_terms", "label": "Payment Terms"},
            {"key": "warranty_months", "label": "Warranty (Months)"},
            {"key": "moq", "label": "MOQ"},
        ],
        "default_weights_json": {
            "landed_cost": 35,
            "technical_compliance": 30,
            "delivery": 15,
            "payment_terms": 10,
            "quality": 10,
        },
        "report_sections_json": ["executive_summary", "cost_breakdown", "technical_deviations", "supplier_ranking", "signoff"],
    },
    {
        "code": "construction",
        "name": "Construction & Infrastructure",
        "description": "Civil materials, TMT steel, cement, HVAC, MEP packages, and subcontractors.",
        "technical_attributes_json": [
            {"key": "material_grade", "label": "Grade / Spec (e.g., Fe550D, M30)", "critical": True, "unit": ""},
            {"key": "standards_compliance", "label": "IS / ASTM Standard", "critical": True, "unit": ""},
            {"key": "dimensions", "label": "Size / Section", "critical": True, "unit": "mm"},
            {"key": "certifications", "label": "MTC / Lab Test Cert", "critical": False, "unit": ""},
            {"key": "site_delivery_scope", "label": "Unloading & Site Scope", "critical": False, "unit": ""},
        ],
        "commercial_attributes_json": [
            {"key": "unit_price", "label": "Base Rate"},
            {"key": "freight_charges", "label": "Transportation / Freight"},
            {"key": "delivery_lead_time_days", "label": "Mobilization / Lead Time"},
            {"key": "payment_terms", "label": "Milestone / Credit Terms"},
            {"key": "warranty_months", "label": "Defect Liability Period"},
        ],
        "default_weights_json": {
            "landed_cost": 45,
            "technical_compliance": 20,
            "delivery": 15,
            "payment_terms": 10,
            "quality": 10,
        },
        "report_sections_json": ["executive_summary", "cost_breakdown", "technical_deviations", "supplier_ranking", "signoff"],
    },
    {
        "code": "pharmaceuticals",
        "name": "Pharmaceuticals & Life Sciences",
        "description": "APIs, excipients, cleanroom consumables, packaging, and GMP services.",
        "technical_attributes_json": [
            {"key": "pharmacopoeia_grade", "label": "IP / BP / USP Grade", "critical": True, "unit": ""},
            {"key": "purity", "label": "Assay / Purity %", "critical": True, "unit": "%"},
            {"key": "gmp_certification", "label": "WHO-GMP / ISO Cert", "critical": True, "unit": ""},
            {"key": "shelf_life", "label": "Shelf Life", "critical": False, "unit": "months"},
            {"key": "cold_chain", "label": "Storage / Cold Chain", "critical": False, "unit": ""},
        ],
        "commercial_attributes_json": [
            {"key": "unit_price", "label": "Price per Unit / kg"},
            {"key": "freight_charges", "label": "Validated Freight"},
            {"key": "delivery_lead_time_days", "label": "Lead Time (Days)"},
            {"key": "payment_terms", "label": "Payment Terms"},
            {"key": "moq", "label": "Batch MOQ"},
        ],
        "default_weights_json": {
            "landed_cost": 25,
            "technical_compliance": 35,
            "delivery": 15,
            "payment_terms": 5,
            "quality": 20,
        },
        "report_sections_json": ["executive_summary", "technical_deviations", "cost_breakdown", "supplier_ranking", "signoff"],
    },
    {
        "code": "logistics",
        "name": "Logistics & Freight",
        "description": "Domestic trucking, ocean/air freight forwarders, warehousing, and 3PL bids.",
        "technical_attributes_json": [
            {"key": "transit_mode", "label": "Mode (Air/Sea/Road)", "critical": True, "unit": ""},
            {"key": "route_coverage", "label": "Lane / Port Coverage", "critical": True, "unit": ""},
            {"key": "insurance_coverage", "label": "Transit Insurance", "critical": False, "unit": ""},
            {"key": "tracking_sla", "label": "GPS / Tracking SLA", "critical": False, "unit": ""},
        ],
        "commercial_attributes_json": [
            {"key": "unit_price", "label": "Base Freight Rate"},
            {"key": "other_charges", "label": "Fuel / Detention / THC"},
            {"key": "delivery_lead_time_days", "label": "Transit Time (Days)"},
            {"key": "payment_terms", "label": "Credit Period"},
        ],
        "default_weights_json": {
            "landed_cost": 40,
            "technical_compliance": 15,
            "delivery": 25,
            "payment_terms": 10,
            "quality": 10,
        },
        "report_sections_json": ["executive_summary", "cost_breakdown", "commercial_terms", "supplier_ranking", "signoff"],
    },
    {
        "code": "it_services",
        "name": "IT Services & Software",
        "description": "SaaS licensing, cloud infrastructure, implementation partners, and AMC quotes.",
        "technical_attributes_json": [
            {"key": "sla_uptime", "label": "SLA Uptime", "critical": True, "unit": "%"},
            {"key": "security_compliance", "label": "SOC2 / ISO 27001", "critical": True, "unit": ""},
            {"key": "support_tier", "label": "Support Response SLA", "critical": False, "unit": ""},
            {"key": "deployment_model", "label": "Cloud / On-Prem", "critical": False, "unit": ""},
        ],
        "commercial_attributes_json": [
            {"key": "unit_price", "label": "License / Resource Rate"},
            {"key": "other_charges", "label": "Onboarding / Setup Fee"},
            {"key": "payment_terms", "label": "Billing Cadence"},
            {"key": "warranty_months", "label": "Contract Term (Months)"},
        ],
        "default_weights_json": {
            "landed_cost": 30,
            "technical_compliance": 30,
            "delivery": 15,
            "payment_terms": 10,
            "quality": 15,
        },
        "report_sections_json": ["executive_summary", "cost_breakdown", "technical_deviations", "supplier_ranking", "signoff"],
    },
    {
        "code": "retail_distribution",
        "name": "Retail & Wholesale Distribution",
        "description": "Private-label goods, FMCG sourcing, packaging supplies, and bulk wholesale.",
        "technical_attributes_json": [
            {"key": "brand_spec", "label": "SKU / Quality Grade", "critical": True, "unit": ""},
            {"key": "packaging_spec", "label": "Case Pack / Retail Pack", "critical": False, "unit": ""},
            {"key": "shelf_life", "label": "Shelf Life", "critical": False, "unit": "months"},
            {"key": "certifications", "label": "FSSAI / Safety Cert", "critical": False, "unit": ""},
        ],
        "commercial_attributes_json": [
            {"key": "unit_price", "label": "Wholesale Unit Price"},
            {"key": "discount_amount", "label": "Volume Rebate / Discount"},
            {"key": "freight_charges", "label": "Delivery Charge"},
            {"key": "delivery_lead_time_days", "label": "Replenishment Lead Time"},
            {"key": "payment_terms", "label": "Credit Terms"},
            {"key": "moq", "label": "MOQ"},
        ],
        "default_weights_json": {
            "landed_cost": 45,
            "technical_compliance": 15,
            "delivery": 15,
            "payment_terms": 15,
            "quality": 10,
        },
        "report_sections_json": ["executive_summary", "cost_breakdown", "commercial_terms", "supplier_ranking", "signoff"],
    },
    {
        "code": "general",
        "name": "General Procurement",
        "description": "Flexible cross-industry template for indirect spend, MRO, and corporate purchasing.",
        "technical_attributes_json": [
            {"key": "material_grade", "label": "Specification / Grade", "critical": False, "unit": ""},
            {"key": "standards_compliance", "label": "Compliance / Standard", "critical": False, "unit": ""},
            {"key": "certifications", "label": "Certifications", "critical": False, "unit": ""},
        ],
        "commercial_attributes_json": [
            {"key": "unit_price", "label": "Unit Price"},
            {"key": "freight_charges", "label": "Freight / Shipping"},
            {"key": "other_charges", "label": "Other Charges"},
            {"key": "delivery_lead_time_days", "label": "Delivery Lead Time (Days)"},
            {"key": "payment_terms", "label": "Payment Terms"},
            {"key": "warranty_months", "label": "Warranty (Months)"},
        ],
        "default_weights_json": {
            "landed_cost": 40,
            "technical_compliance": 20,
            "delivery": 15,
            "payment_terms": 15,
            "quality": 10,
        },
        "report_sections_json": ["executive_summary", "cost_breakdown", "commercial_terms", "supplier_ranking", "signoff"],
    },
]


def ensure_system_templates(db: Session) -> None:
    existing_codes = {
        row[0]
        for row in db.query(IndustryTemplate.code).filter(IndustryTemplate.is_system == True).all()
    }
    created = False
    for tpl in SYSTEM_TEMPLATES:
        if tpl["code"] not in existing_codes:
            db.add(
                IndustryTemplate(
                    organisation_id=None,
                    code=tpl["code"],
                    name=tpl["name"],
                    description=tpl["description"],
                    is_system=True,
                    technical_attributes_json=tpl["technical_attributes_json"],
                    commercial_attributes_json=tpl["commercial_attributes_json"],
                    default_weights_json=tpl["default_weights_json"],
                    report_sections_json=tpl["report_sections_json"],
                )
            )
            created = True
    if created:
        db.commit()
