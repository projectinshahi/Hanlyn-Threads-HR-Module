/**
 * Makes a collection append-only: documents can be inserted and read, never changed or removed.
 * Used for raw punch events and audit logs.
 */
export function appendOnly(schema) {
  const refuse = () => { throw Object.assign(new Error('This collection is append-only: records cannot be changed or deleted.'), { code: 'APPEND_ONLY' }); };
  schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete'], { document: true, query: true }, refuse);
  schema.pre('save', function () { if (!this.isNew) refuse(); });
  schema.pre('bulkWrite', (ops) => { if (ops.some((o) => !o.insertOne)) refuse(); });
}
