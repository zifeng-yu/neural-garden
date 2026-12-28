// Shared by the isolated HTTP preview and API integration tests. Return the
// wire DTO, not the frontend's internal Answer/Source representation.
export function answerFixture(sources) {
  const source = sources[0];
  if (!source) return { status: 'insufficient_evidence', claims: [], sources: [] };
  return {
    status: 'answered',
    claims: [{ text: '原文可用于核查检索结果。', source_ids: [source.id] }],
    sources: [
      {
        source_id: source.id,
        document_id: source.documentId,
        chunk_id: source.chunkId,
        content_hash: source.hash,
        text: source.excerpt,
        title: source.title,
        document_identity: source.identity,
        document_version: source.version,
        anchor: source.anchor,
      },
    ],
  };
}
