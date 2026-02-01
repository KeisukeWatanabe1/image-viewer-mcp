import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';

export interface ImageInfo {
    path: string;
    name: string;
    size: number;
    mimeType: string;
    base64Data: string;
    wasResized: boolean;
    originalDimensions?: { width: number; height: number };
    newDimensions?: { width: number; height: number };
}

interface ResizeResult {
    data: Buffer;
    wasResized: boolean;
    originalDimensions?: { width: number; height: number };
    newDimensions?: { width: number; height: number };
}

const SUPPORTED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp', '.svg'];

const MAX_FILE_SIZE = 5 * 1024 * 1024;  // 5MB
const MAX_DIMENSION = 8000;              // 8000px
const TARGET_DIMENSION = 1568;           // Claude recommended size

export function getMimeType(filePath: string): string {
    const ext = path.extname(filePath).toLowerCase();
    switch (ext) {
        case '.jpg':
        case '.jpeg':
            return 'image/jpeg';
        case '.png':
            return 'image/png';
        case '.gif':
            return 'image/gif';
        case '.bmp':
            return 'image/bmp';
        case '.webp':
            return 'image/webp';
        case '.svg':
            return 'image/svg+xml';
        default:
            return 'application/octet-stream';
    }
}

export function isImageFile(filePath: string): boolean {
    const ext = path.extname(filePath).toLowerCase();
    return SUPPORTED_EXTENSIONS.includes(ext);
}

async function resizeImageIfNeeded(imageBuffer: Buffer, mimeType: string): Promise<ResizeResult> {
    // SVG files don't need resizing (they're vector-based)
    if (mimeType === 'image/svg+xml') {
        return { data: imageBuffer, wasResized: false };
    }

    const metadata = await sharp(imageBuffer).metadata();
    const width = metadata.width || 0;
    const height = metadata.height || 0;
    const fileSize = imageBuffer.length;

    const needsResize = fileSize > MAX_FILE_SIZE ||
                        width > MAX_DIMENSION ||
                        height > MAX_DIMENSION;

    if (!needsResize) {
        return { data: imageBuffer, wasResized: false };
    }

    // Resize while maintaining aspect ratio
    const resizedBuffer = await sharp(imageBuffer)
        .resize(TARGET_DIMENSION, TARGET_DIMENSION, {
            fit: 'inside',
            withoutEnlargement: true
        })
        .toBuffer();

    const newMetadata = await sharp(resizedBuffer).metadata();

    return {
        data: resizedBuffer,
        wasResized: true,
        originalDimensions: { width, height },
        newDimensions: {
            width: newMetadata.width || 0,
            height: newMetadata.height || 0
        }
    };
}

export async function loadImage(imagePath: string): Promise<ImageInfo> {
    // Resolve the path to handle ~ and relative paths
    const resolvedPath = path.resolve(imagePath.replace(/^~/, process.env.HOME || ''));

    if (!fs.existsSync(resolvedPath)) {
        throw new Error(`Image file not found: ${resolvedPath}`);
    }

    if (!isImageFile(resolvedPath)) {
        throw new Error(`File is not a supported image type: ${resolvedPath}`);
    }

    const imageBuffer = fs.readFileSync(resolvedPath);
    const mimeType = getMimeType(resolvedPath);

    const resizeResult = await resizeImageIfNeeded(imageBuffer, mimeType);
    const base64Data = resizeResult.data.toString('base64');

    return {
        path: resolvedPath,
        name: path.basename(resolvedPath),
        size: resizeResult.data.length,
        mimeType: mimeType,
        base64Data: base64Data,
        wasResized: resizeResult.wasResized,
        originalDimensions: resizeResult.originalDimensions,
        newDimensions: resizeResult.newDimensions
    };
}

export async function findImages(searchPath: string, recursive: boolean = false): Promise<string[]> {
    const resolvedPath = path.resolve(searchPath.replace(/^~/, process.env.HOME || ''));
    
    if (!fs.existsSync(resolvedPath)) {
        throw new Error(`Directory not found: ${resolvedPath}`);
    }

    const results: string[] = [];
    
    function scanDirectory(dirPath: string) {
        const items = fs.readdirSync(dirPath);
        
        for (const item of items) {
            const itemPath = path.join(dirPath, item);
            const stats = fs.statSync(itemPath);
            
            if (stats.isFile() && isImageFile(itemPath)) {
                results.push(itemPath);
            } else if (stats.isDirectory() && recursive) {
                scanDirectory(itemPath);
            }
        }
    }
    
    const stats = fs.statSync(resolvedPath);
    if (stats.isFile()) {
        if (isImageFile(resolvedPath)) {
            results.push(resolvedPath);
        }
    } else if (stats.isDirectory()) {
        scanDirectory(resolvedPath);
    }
    
    return results.sort();
}