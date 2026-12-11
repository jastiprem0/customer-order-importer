import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ImportsService } from './imports.service';

@Controller('imports')
export class ImportsController {
  constructor(private readonly importsService: ImportsService) {}

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', {
    limits: { fileSize: 5 * 1024 * 1024 },
  }))
  async previewOrders(
    @UploadedFile() file?: { originalname: string; size: number; buffer: Buffer },
  ) {
    if (!file) {
      throw new BadRequestException('Upload a CSV using the field named file.');
    }

    return this.importsService.previewOrders(file.buffer, file.originalname, file.size);
  }

  @Get(':id')
  getPreview(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.importsService.getPreview(id);
  }

  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  confirmImport(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.importsService.confirm(id);
  }
}
