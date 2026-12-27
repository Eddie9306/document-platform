import { Injectable, OnModuleInit } from "@nestjs/common";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  CreateBucketCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
} from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";

export const uploadLimit = 20 * 1024 * 1024;
export const previewLimit = 50 * 1024 * 1024;

@Injectable()
export class StorageService implements OnModuleInit {
  private readonly options = {
    region: process.env.S3_REGION ?? "us-east-1",
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY ?? "",
      secretAccessKey: process.env.S3_SECRET_KEY ?? "",
    },
    requestChecksumCalculation: "WHEN_REQUIRED" as const,
  };
  private readonly client = new S3Client({
    ...this.options,
    endpoint: process.env.S3_ENDPOINT,
  });
  private readonly signer = new S3Client({
    ...this.options,
    endpoint: process.env.S3_PUBLIC_ENDPOINT ?? process.env.S3_ENDPOINT,
  });
  private readonly Bucket = process.env.S3_BUCKET ?? "folio";

  async onModuleInit() {
    if (process.env.S3_CREATE_BUCKET !== "true") return;
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.Bucket }));
    } catch (error) {
      if (
        (error as { $metadata?: { httpStatusCode: number } }).$metadata
          ?.httpStatusCode !== 404
      )
        throw error;
      await this.client.send(new CreateBucketCommand({ Bucket: this.Bucket }));
    }
  }
  sign(key: string, size: number) {
    return createPresignedPost(this.signer, {
      Bucket: this.Bucket,
      Key: key,
      Expires: 300,
      Conditions: [["content-length-range", size, size]],
    });
  }
  async get(Key: string, max: number) {
    const object = await this.client.send(
      new GetObjectCommand({ Bucket: this.Bucket, Key }),
    );
    if (!object.Body || !object.ContentLength || object.ContentLength > max) {
      (object.Body as import("node:stream").Readable | undefined)?.destroy();
      throw Error("Invalid object size");
    }
    return Buffer.from(await object.Body.transformToByteArray());
  }
  async put(
    Key: string,
    Body: Buffer,
    ContentType = "application/octet-stream",
  ) {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.Bucket, Key, Body, ContentType }),
    );
  }
  async remove(Key: string) {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.Bucket, Key }),
    );
  }
  async removePrefix(Prefix: string) {
    let truncated;
    do {
      const objects = await this.client.send(
        new ListObjectsV2Command({ Bucket: this.Bucket, Prefix, MaxKeys: 100 }),
      );
      for (const entry of objects.Contents ?? [])
        if (entry.Key) await this.remove(entry.Key);
      truncated = objects.IsTruncated;
    } while (truncated);
  }
}
