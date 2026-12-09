const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadBucketCommand } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
const env = require("../config/env");

process.env.AWS_REGION = env.s3Region;
process.env.AWS_ACCESS_KEY_ID = env.s3AccessKey;
process.env.AWS_SECRET_ACCESS_KEY = env.s3SecretKey;

const s3 = new S3Client(
    {
        endpoint: env.s3Endpoint,
        region: env.s3Region,
        forcePathStyle: true,
        requestChecksumCalculation: "WHEN_REQUIRED",
        responseChecksumValidation: "WHEN_REQUIRED",
        credentials:
            {
                accessKeyId: env.s3AccessKey,
                secretAccessKey: env.s3SecretKey
            }
    });

async function uploadBuffer(storageKey, buffer, mimeType)
{
    const command = new PutObjectCommand(
        {
            Bucket: env.s3Bucket,
            Key: storageKey,
            Body: buffer,
            ContentType: mimeType
        });

    await s3.send(command);
}

async function downloadBuffer(storageKey)
{
    const command = new GetObjectCommand(
        {
            Bucket: env.s3Bucket,
            Key: storageKey
        });

    const response = await s3.send(command);
    const chunks = [];

    for await (const chunk of response.Body)
    {
        chunks.push(chunk);
    }

    return Buffer.concat(chunks);
}

async function deleteObject(storageKey)
{
    await s3.send(new DeleteObjectCommand({
        Bucket: env.s3Bucket,
        Key: storageKey
    }));
}

function contentDisposition(filename, disposition)
{
    const safeName = filename.replace(/[\r\n"\\]/g, "_").replace(/[^\x20-\x7E]/g, "_");
    const encodedName = encodeURIComponent(filename).replace(/['()*]/g, (character) =>
        `%${character.charCodeAt(0).toString(16).toUpperCase()}`
    );
    return `${disposition}; filename="${safeName}"; filename*=UTF-8''${encodedName}`;
}

async function getPresignedDownloadUrl(storageKey, filename, disposition = "attachment")
{
    const command = new GetObjectCommand(
        {
            Bucket: env.s3Bucket,
            Key: storageKey,
            ResponseContentDisposition: contentDisposition(filename, disposition)
        });

    return await getSignedUrl(s3, command, { expiresIn: 60 });
}

async function checkBucketHealth()
{
    await s3.send(new HeadBucketCommand({ Bucket: env.s3Bucket }));
}

module.exports = { uploadBuffer, downloadBuffer, deleteObject, getPresignedDownloadUrl, checkBucketHealth };