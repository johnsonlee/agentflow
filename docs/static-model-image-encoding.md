# Static model image bytes

The app exports its original procedural atlas without changing any RGBA component, including RGB beneath zero alpha and partially transparent colours. The atlas is encoded as RGBA8 PNG with filter-zero rows and deterministic stored-deflate blocks. This avoids a Canvas image conversion. The uncompressed PNG is larger; the existing 16 MiB final model limit remains unchanged.

Three still exports the existing static scene, attributes, indices, materials, UVs and lighting. A bounded container step replaces only an exclusive terminal embedded atlas image. All other JSON values and non-image binary bytes remain exact. Unsupported layouts, external resources, sparse or unclassified image references, stale sources and oversize outputs are refused. No private exporter hooks or dependency changes are used.

This is an application encoding choice. It does not establish native Education appearance or asset rights. Independent actual download, full RGBA/geometry parsing, Khronos validation and a separate disk viewer are required on the final source version. Model tests and mocked exporter tests do not replace those checks.
