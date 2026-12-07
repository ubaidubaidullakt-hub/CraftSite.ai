import { COMPANION_SCOPE_CATALOG } from './types.ts';

export function buildCompanionOpenApiSpec(baseUrl: string): Record<string, unknown> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const scopesMap: Record<string, string> = {};
  for (const item of COMPANION_SCOPE_CATALOG) {
    scopesMap[item.scope] = `${item.title} — ${item.description}`;
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'CraftSite Companion API',
      version: '1.0.0',
      summary: 'Authorized AI Agent API for building, editing, versioning, and publishing CraftSite websites.',
      description:
        `Official CraftSite Companion REST API authenticated via OAuth 2.0 Authorization Code + PKCE (S256). Allows authorized AI agents such as ChatGPT to inspect accounts, manage projects and files, generate websites, and publish live CraftSite sites. Also exposed as a Remote MCP Server at ${cleanBase}/mcp with protected resource metadata at ${cleanBase}/.well-known/oauth-protected-resource.`,
    },
    servers: [
      {
        url: cleanBase,
        description: 'CraftSite Production / Companion Endpoint',
      },
    ],
    security: [{ CraftSiteOAuth: ['full_access'] }],
    components: {
      securitySchemes: {
        CraftSiteOAuth: {
          type: 'oauth2',
          description: 'OAuth 2.0 Authorization Code flow with PKCE support for CraftSite Companion.',
          flows: {
            authorizationCode: {
              authorizationUrl: `${cleanBase}/oauth/authorize`,
              tokenUrl: `${cleanBase}/api/oauth/companion/token`,
              refreshUrl: `${cleanBase}/api/oauth/companion/token`,
              scopes: scopesMap,
            },
          },
        },
      },
      schemas: {
        ErrorResponse: {
          type: 'object',
          required: ['error', 'message'],
          properties: {
            error: { type: 'string', example: 'insufficient_scope' },
            message: { type: 'string' },
            requiredScope: { type: 'string' },
            details: { type: ['object', 'array', 'string', 'null'] },
          },
        },
        FileOperation: {
          type: 'object',
          required: ['op'],
          properties: {
            op: {
              type: 'string',
              enum: [
                'create_folder',
                'create_file',
                'write_file',
                'replace_file',
                'append_file',
                'delete_file',
                'delete_folder',
                'rename_file',
                'move_file',
              ],
            },
            path: { type: 'string', example: 'index.html' },
            content: { type: 'string' },
            search: { type: 'string' },
            replace: { type: 'string' },
            newPath: { type: 'string' },
          },
        },
        ProjectSummary: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            ownerUid: { type: 'string' },
            name: { type: 'string' },
            description: { type: 'string' },
            templateType: { type: 'string' },
            status: { type: 'string', enum: ['active', 'archived'] },
            publishedSlug: { type: ['string', 'null'] },
            liveUrl: { type: ['string', 'null'] },
            previewUrl: { type: 'string' },
            fileCount: { type: 'integer' },
            folderCount: { type: 'integer' },
            totalEncodedBytes: { type: 'integer' },
            createdAt: { type: 'integer' },
            updatedAt: { type: 'integer' },
          },
        },
        ProjectFile: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            path: { type: 'string' },
            type: { type: 'string', enum: ['file', 'folder'] },
            mimeType: { type: 'string' },
            encoding: { type: 'string', enum: ['utf8', 'base64'] },
            content: { type: 'string' },
            originalSize: { type: 'integer' },
            encodedSize: { type: 'integer' },
            createdAt: { type: 'integer' },
            updatedAt: { type: 'integer' },
          },
        },
      },
    },
    paths: {
      '/api/companion/v1/me': {
        get: {
          operationId: 'getCompanionAccount',
          summary: 'Get authorized CraftSite account & active plan',
          security: [{ CraftSiteOAuth: ['account:read'] }],
          responses: {
            '200': {
              description: 'Authorized user profile, plan limits, and project counts',
            },
            '401': { description: 'Unauthorized' },
          },
        },
      },
      '/api/companion/v1/projects': {
        get: {
          operationId: 'listProjects',
          summary: 'List all CraftSite projects for the authorized account',
          security: [{ CraftSiteOAuth: ['projects:read'] }],
          responses: {
            '200': {
              description: 'List of projects',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      projects: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/ProjectSummary' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        post: {
          operationId: 'createProject',
          summary: 'Create a new CraftSite website project (optionally AI-generated)',
          security: [{ CraftSiteOAuth: ['projects:create'] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['name'],
                  properties: {
                    name: { type: 'string', example: 'Studio Portfolio' },
                    description: { type: 'string' },
                    starterTemplate: {
                      type: 'string',
                      enum: ['blank', 'landing', 'portfolio'],
                    },
                    prompt: {
                      type: 'string',
                      description: 'Optional AI prompt to generate initial multi-file website code.',
                    },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'Project created' },
            '400': { description: 'Validation or quota error' },
            '403': { description: 'Insufficient scope or project limit reached' },
          },
        },
      },
      '/api/companion/v1/projects/{projectId}': {
        get: {
          operationId: 'getProject',
          summary: 'Inspect a CraftSite project, quota, file manifest, and preview info',
          security: [{ CraftSiteOAuth: ['projects:read'] }],
          parameters: [
            {
              name: 'projectId',
              in: 'path',
              required: true,
              schema: { type: 'string' },
            },
          ],
          responses: {
            '200': { description: 'Project details and file manifest' },
            '404': { description: 'Project not found' },
          },
        },
      },
      '/api/companion/v1/projects/{projectId}/files': {
        get: {
          operationId: 'listProjectFiles',
          summary: 'List all files and folders in a project',
          security: [{ CraftSiteOAuth: ['files:read'] }],
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
            {
              name: 'includeContent',
              in: 'query',
              required: false,
              schema: { type: 'boolean', default: false },
            },
          ],
          responses: {
            '200': { description: 'Project file tree and storage quota summary' },
          },
        },
        post: {
          operationId: 'createProjectFile',
          summary: 'Create (or overwrite) a file in a project',
          security: [{ CraftSiteOAuth: ['files:write'] }],
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['path', 'content'],
                  properties: {
                    path: { type: 'string', example: 'assets/css/theme.css' },
                    content: { type: 'string' },
                    encoding: { type: 'string', enum: ['utf8', 'base64'], default: 'utf8' },
                    overwrite: { type: 'boolean', default: true },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'File created' },
          },
        },
      },
      '/api/companion/v1/projects/{projectId}/files/{fileId}': {
        get: {
          operationId: 'readProjectFile',
          summary: 'Read a single file by fileId or normalized relative path',
          security: [{ CraftSiteOAuth: ['files:read'] }],
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'fileId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: {
            '200': { description: 'File record and content' },
            '404': { description: 'File not found' },
          },
        },
        put: {
          operationId: 'updateProjectFile',
          summary: 'Edit or rename/move an existing project file',
          security: [{ CraftSiteOAuth: ['files:write'] }],
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'fileId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    content: { type: 'string' },
                    newPath: { type: 'string' },
                    encoding: { type: 'string', enum: ['utf8', 'base64'] },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'File updated' },
          },
        },
        delete: {
          operationId: 'deleteProjectFile',
          summary: 'Delete a project file or folder by fileId or path',
          security: [{ CraftSiteOAuth: ['files:delete'] }],
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'fileId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: {
            '200': { description: 'Deleted successfully' },
          },
        },
      },
      '/api/companion/v1/projects/{projectId}/folders': {
        post: {
          operationId: 'createProjectFolder',
          summary: 'Create a folder (and parent folders) inside a project',
          security: [{ CraftSiteOAuth: ['files:write'] }],
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['path'],
                  properties: {
                    path: { type: 'string', example: 'assets/images' },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'Folder created' },
          },
        },
      },
      '/api/companion/v1/projects/{projectId}/operations': {
        post: {
          operationId: 'applyProjectOperations',
          summary: 'Apply atomic multi-file operations or generate/update website code via AI prompt',
          security: [{ CraftSiteOAuth: ['files:write'] }],
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    summary: { type: 'string' },
                    prompt: {
                      type: 'string',
                      description: 'Natural language instruction to generate or update the website.',
                    },
                    operations: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/FileOperation' },
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Operations applied and project metrics synced' },
          },
        },
      },
      '/api/companion/v1/projects/{projectId}/generate': {
        post: {
          operationId: 'generateWebsite',
          summary: 'Generate or update website code via AI prompt',
          security: [{ CraftSiteOAuth: ['files:write'] }],
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['prompt'],
                  properties: {
                    prompt: {
                      type: 'string',
                      description: 'Detailed natural language instruction for generating or updating the website.',
                    },
                    summary: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'AI generation applied to project files' },
          },
        },
      },
      '/api/companion/v1/projects/{projectId}/publish': {
        post: {
          operationId: 'publishProject',
          summary: 'Publish or update a live CraftSite website',
          security: [{ CraftSiteOAuth: ['projects:publish'] }],
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: false,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    slug: { type: 'string', example: 'acme-studio' },
                    siteTitle: { type: 'string', example: 'Acme Studio' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Published successfully with live URL' },
            '409': { description: 'Slug already claimed' },
          },
        },
      },
      '/api/companion/v1/projects/{projectId}/publish-status': {
        get: {
          operationId: 'getPublishStatus',
          summary: 'Check publishing status and live URL of a project',
          security: [{ CraftSiteOAuth: ['projects:read'] }],
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: {
            '200': { description: 'Current publishing status' },
          },
        },
      },
      '/api/companion/v1/projects/{projectId}/versions': {
        get: {
          operationId: 'listProjectVersions',
          summary: 'List saved version checkpoints when supported by user plan',
          security: [{ CraftSiteOAuth: ['projects:read'] }],
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: {
            '200': { description: 'Version capability status and checkpoints' },
          },
        },
        post: {
          operationId: 'manageProjectVersion',
          summary: 'Create or restore a project version checkpoint when supported',
          security: [{ CraftSiteOAuth: ['projects:manage'] }],
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: false,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    action: { type: 'string', enum: ['create', 'restore'], default: 'create' },
                    versionId: { type: 'string' },
                    name: { type: 'string' },
                    description: { type: 'string' },
                    summary: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'Version created or restored' },
            '403': { description: 'Plan does not include manual version checkpoints' },
          },
        },
      },
    },
  };
}
