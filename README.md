# PDF to Markdown Converter

This project provides a reproducible development environment and a script to convert PDF files to Markdown.

## Setup

1. Ensure you have Python 3.10+ installed.
2. Install the dependencies using the provided `requirements.txt`:
   ```bash
   pip install -r requirements.txt
   ```

## Usage

To convert a PDF to Markdown, run the `convert_pdf.py` script with the input file and output directory:
```bash
python convert_pdf.py /path/to/input.pdf /path/to/output_dir
```

The script will extract text from the PDF and save it as a `.md` file in the specified output directory.
