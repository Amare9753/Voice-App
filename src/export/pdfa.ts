import { PDFDocument, PDFName, PDFString } from 'pdf-lib';

const iccUrl = new URL('./fonts/sRGB-v2-micro.icc', import.meta.url);

export interface PdfAInfo {
  title: string;
  author: string;
  entryId: string;
  created: Date;
  signed: Date;
}

export async function applyPdfA(doc: PDFDocument, info: PdfAInfo): Promise<void> {
  doc.setTitle(info.title);
  doc.setAuthor(info.author);
  doc.setSubject(info.entryId);
  doc.setCreator('Voice-App');
  doc.setProducer('Voice-App');
  doc.setCreationDate(info.created);
  doc.setModificationDate(info.signed);
  doc.setKeywords([info.entryId, 'Voice-App']);

  const xmp = xmpPacket(info);
  const metadata = doc.context.stream(new TextEncoder().encode(xmp), {
    Type: 'Metadata',
    Subtype: 'XML',
  });
  doc.catalog.set(PDFName.of('Metadata'), doc.context.register(metadata));

  const profile = doc.context.stream(await loadIcc(), { N: 3 });
  const profileRef = doc.context.register(profile);
  const intent = doc.context.obj({
    Type: 'OutputIntent',
    S: 'GTS_PDFA1',
    OutputConditionIdentifier: PDFString.of('sRGB'),
    RegistryName: PDFString.of('http://www.color.org'),
    Info: PDFString.of('sRGB IEC61966-2.1'),
    DestOutputProfile: profileRef,
  });
  doc.catalog.set(PDFName.of('OutputIntents'), doc.context.obj([doc.context.register(intent)]));
}

async function loadIcc(): Promise<Uint8Array> {
  if (iccUrl.protocol === 'file:') {
    const fs = await import('node:fs/promises');
    return new Uint8Array(await fs.readFile(iccUrl));
  }
  const response = await fetch(iccUrl);
  if (!response.ok) throw new Error('Could not load the sRGB profile.');
  return new Uint8Array(await response.arrayBuffer());
}

function xmpPacket(info: PdfAInfo): string {
  const created = info.created.toISOString();
  const signed = info.signed.toISOString();
  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:dc="http://purl.org/dc/elements/1.1/"
    xmlns:xmp="http://ns.adobe.com/xap/1.0/"
    xmlns:pdf="http://ns.adobe.com/pdf/1.3/"
    xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xml(info.title)}</rdf:li></rdf:Alt></dc:title>
   <dc:creator><rdf:Seq><rdf:li>${xml(info.author)}</rdf:li></rdf:Seq></dc:creator>
   <dc:identifier>${xml(info.entryId)}</dc:identifier>
   <xmp:CreateDate>${created}</xmp:CreateDate>
   <xmp:ModifyDate>${signed}</xmp:ModifyDate>
   <pdf:Producer>Voice-App</pdf:Producer>
   <pdfaid:part>2</pdfaid:part>
   <pdfaid:conformance>B</pdfaid:conformance>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

function xml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
