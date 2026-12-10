/**
 * Helpers of the "Document from images" dialog that need no DOM.
 */

/**
 * @import { MetadataFieldInfo, MetadataFieldValue } from '../../modules/api-client-v1.js'
 * @import { ImageUploadConfig } from './plugin.js'
 */

/**
 * The file name without a path (in a ZIP archive)
 * @param {string} name
 * @returns {string}
 */
export function baseName(name) {
  return name.split('/').pop() || name
}

/**
 * The upload settings of a backend plugin endpoint (`image_upload`, snake case) as an
 * {@link ImageUploadConfig}
 * @param {string} id - Id of the upload method
 * @param {string} label - Label of the upload method, the default title
 * @param {Record<string, any>} settings - The endpoint's `image_upload`
 * @returns {ImageUploadConfig}
 */
export function configFromEndpoint(id, label, settings) {
  return {
    id,
    title: settings.title || label,
    description: settings.description,
    variant: settings.variant,
    extractor: settings.extractor,
    extractorOptions: settings.extractor_options,
    ocr: Boolean(settings.ocr),
    labelScheme: settings.label_scheme,
    docIdField: settings.doc_id_field
  }
}

/**
 * The values to keep for the next document of a batch: those of the `shared` fields
 * @param {MetadataFieldInfo[]} fields
 * @param {Record<string, MetadataFieldValue>} values
 * @returns {Record<string, MetadataFieldValue>}
 */
export function sharedValues(fields, values) {
  return Object.fromEntries(fields.filter(field => field.shared && values[field.id] !== undefined).map(field => [field.id, values[field.id]]))
}
