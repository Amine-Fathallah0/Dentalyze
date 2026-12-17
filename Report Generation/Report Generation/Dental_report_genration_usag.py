""""This script demonstrates how to use the DentalReportGenerator class to create a dental report based on detected dental conditions and patient information. It initializes the generator with an API key, generates a report from the provided detections and patient info, prints the report text, and saves it to a text file.

The OpenRouter key is read from the API_KEY environment variable (same name as in
pcdental/.env.example). Never hardcode it here. The patient details below are
placeholders, not a real patient.
"""
import os

from dental_report_generator import DentalReportGenerator

detections = [
    {"class": "tooth_decay", "confidence": 0.81, "region": "upper_jaw", "tooth_number": "26"},
    {"class": "wisdom_tooth", "confidence": 0.91, "region": "lower_jaw", "tooth_number": "48"},
    {"class": "mandibular_nerve", "confidence": 0.88, "region": "lower_jaw"},
]

patient_info = {
    "name": "Example Patient",
    "dob": "1990-01-01",
    "exam_date": "2026-01-01",
    "dentist": "Dr. Example Dentist",
}

gen = DentalReportGenerator(api_key=os.getenv("API_KEY"))
report = gen.generate(detections, patient_info)
print(report.text)
report.save_txt("sample_report.txt")