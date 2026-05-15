import os
import argparse
from pdfminer.high_level import extract_text

def convert_pdf_to_markdown(input_path, output_dir):
    """
    Converts a single PDF file to Markdown/Text using pdfminer.six.
    """
    print(f"Extracting text from {input_path}...")
    
    try:
        text = extract_text(input_path)
        
        base_name = os.path.splitext(os.path.basename(input_path))[0]
        output_file = os.path.join(output_dir, f"{base_name}.md")
        
        with open(output_file, 'w', encoding='utf-8') as f:
            f.write(text)
            
        print(f"Conversion complete. Output saved to: {output_file}")
    except Exception as e:
        print(f"Error during extraction: {e}")

def main():
    parser = argparse.ArgumentParser(description="Convert PDF to Markdown")
    parser.add_argument("input_pdf", help="Path to the input PDF file")
    parser.add_argument("output_dir", help="Directory to save the converted Markdown file")
    
    args = parser.parse_args()
    
    if not os.path.exists(args.input_pdf):
        print(f"Error: Input file '{args.input_pdf}' does not exist.")
        return

    if not os.path.exists(args.output_dir):
        os.makedirs(args.output_dir)
        print(f"Created output directory: {args.output_dir}")

    convert_pdf_to_markdown(args.input_pdf, args.output_dir)

if __name__ == "__main__":
    main()
