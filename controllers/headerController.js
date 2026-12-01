const { Header, SheetData, SheetDataSnapshot, OperationLog } = require('../models');
const Template = require('../models/Template');
const MapHeader = require('../models/MapHeader');
const MappingTemplate = require('../models/MappingTemplate');
const sequelize = require('../config/database');
const { v4: uuidv4 } = require('uuid');
const { exportHeader } = require('../services/excelService');
const { DataTypes } = require('sequelize');
const { desiredOrderType } = require('../utils/headerOrderList');
const desiredOrder = require('../utils/headerOrderList').desiredOrder;
const { createLog } = require("../utils/auditLogger");
const { getUserName } = require('./userController');

async function createHeader(req, res) {
  const username = await getUserName(req.userId);
  try {
    const { id, name, criticalityLevel, columnType } = req.body;

    if (!id || id.trim().length === 0) {
      return res.status(400).json({ error: 'Template ID is required and must be a non-empty' });
    }
    // Validate inputs
    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      return res.status(400).json({ error: 'Name is required and must be a non-empty string' });
    }
    if (!criticalityLevel || !['1', '2', '3'].includes(criticalityLevel)) {
      return res.status(400).json({ error: "Criticality level must be one of '1', '2', '3'" });
    }
    if (!columnType || !['text', 'integer', 'decimal', 'Date', 'Y/N', 'number', 'character'].includes(columnType)) {
      return res.status(400).json({ error: "Column type must be one of 'text', 'integer', 'decimal', 'Date', 'Y/N', 'number', 'character'" });
    }


    const header = await sequelize.transaction(async (t) => {
      return await Header.create(
        {
          id: uuidv4(),
          name: name.trim(),
          criticalityLevel,
          columnType,
          templateId: id,
        },
        { transaction: t }
      );
    });
    await createLog({ action: 'CREATE_HEADER', username, performedBy: req.userId, details: `Header '${name}' created with ID: ${header.id} for Template ID: ${id}` });
    res.status(201).json({
      id: header.id,
      name: header.name,
      criticalityLevel: header.criticalityLevel,
      columnType: header.columnType,
    });
  } catch (error) {
    console.error('Error creating header:', error);
    res.status(500).json({ error: error.message });
  }
}

async function createBaseHeader(req, res) {
  const username = await getUserName(req.userId);
  try {
    const { templateId } = req.query;

    if (!templateId || templateId.trim().length === 0) {
      return res.status(400).json({ error: 'Template ID is required and must be non-empty' });
    }

    const headersToCreate = desiredOrder.map((headerName, index) => ({
      id: uuidv4(),
      name: headerName.trim(),
      criticalityLevel: '3',
      columnType: desiredOrderType[index].trim(),
      templateId,
    }));

    const createdHeaders = await sequelize.transaction(async (t) => {
      return await Header.bulkCreate(headersToCreate, { transaction: t, returning: true, validate: true });
    });
    await createLog({ action: 'CREATE_BASE_HEADERS', username, performedBy: req.userId, details: `Created base headers for Template ID: ${templateId}. Total headers created: ${createdHeaders.length}` });
    return res.status(201).json({
      headers: createdHeaders.map((h) => ({
        id: h.id,
        name: h.name,
        criticalityLevel: h.criticalityLevel,
        columnType: h.columnType,
      })),
    });
  } catch (error) {
    await createLog({ action: 'CREATE_BASE_HEADERS_FAILED', username, performedBy: req.userId, details: `Failed to create base headers for Template ID: ${req.query.templateId}: ${error.message}` });
    console.error('Error creating base headers:', error);
    res.status(500).json({ error: error.message });
  }
}

async function updateHeader(req, res) {
  const username = await getUserName(req.userId);
  try {
    const { id } = req.params;
    const { name, criticalityLevel, columnType } = req.body;

    // Validate inputs
    if (!id || typeof id !== 'string' || id.trim().length === 0) {
      return res.status(400).json({ error: 'Header ID is required and must be a non-empty string' });
    }
    if (name && (typeof name !== 'string' || name.trim().length === 0)) {
      return res.status(400).json({ error: 'Name must be a non-empty string' });
    }
    if (criticalityLevel && !['1', '2', '3'].includes(criticalityLevel)) {
      return res.status(400).json({ error: "Criticality level must be one of '1', '2', '3'" });
    }
    if (columnType && !['text', 'integer', 'decimal', 'Date', 'Y/N', 'number', 'character'].includes(columnType)) {
      return res.status(400).json({ error: "Column type must be one of 'text', 'integer', 'decimal', 'Date', 'Y/N', 'number', 'character'" });
    }

    // Find header
    const header = await Header.findByPk(id);
    if (!header) {
      return res.status(404).json({ error: 'Header not found' });
    }

    // Update header within a transaction
    const updatedHeader = await sequelize.transaction(async (t) => {
      if (name) header.name = name.trim();
      if (criticalityLevel) header.criticalityLevel = criticalityLevel;
      if (columnType) header.columnType = columnType;

      await header.save({ transaction: t });
      return header;
    });
    await createLog({ action: 'UPDATE_HEADER', username, performedBy: req.userId, details: `Updated Header with ID: ${id}` });
    res.status(200).json({
      id: updatedHeader.id,
      name: updatedHeader.name,
      criticalityLevel: updatedHeader.criticalityLevel,
      columnType: updatedHeader.columnType,
    });
  } catch (error) {
    await createLog({ action: 'UPDATE_HEADER_FAILED', username, performedBy: req.userId, details: `Failed to update Header with ID: ${req.params.id}: ${error.message}` });
    console.error('Error updating header:', error);
    res.status(500).json({ error: error.message });
  }
}

async function deleteHeader(req, res) {
  const username = await getUserName(req.userId);
  try {
    const { id } = req.params;

    // Validate input
    if (!id || typeof id !== 'string' || id.trim().length === 0) {
      return res.status(400).json({ error: 'Header ID is required and must be a non-empty string' });
    }

    // Delete header within a transaction
    const result = await sequelize.transaction(async (t) => {
      const header = await Header.findByPk(id, { transaction: t });
      if (!header) {
        return { deleted: false, message: 'Header not found' };
      }

      await header.destroy({ transaction: t });
      return { deleted: true, message: 'Header deleted successfully' };
    });

    if (!result.deleted) {
      return res.status(404).json({ error: result.message });
    }
    await createLog({ action: 'DELETE_HEADER', username, performedBy: req.userId, details: `Deleted Header with ID: ${id}` });
    res.status(200).json(result);
  } catch (error) {
    await createLog({ action: 'DELETE_HEADER_FAILED', username, performedBy: req.userId, details: `Failed to delete Header with ID: ${req.params.id}: ${error.message}` });
    console.error('Error deleting header:', error);
    res.status(500).json({ error: error.message });
  }
}

function normalize(str) {
  return str.toLowerCase().replace(/[_\s]/g, '');
}

function sortHeadersFlexibleMatch(headers) {
  const normalizedToHeader = new Map();
  const normalizedOriginals = [];

  for (const h of headers) {
    const norm = normalize(h.name);
    normalizedToHeader.set(norm, h);
    normalizedOriginals.push(norm);
  }

  const ordered = [];
  const matchedKeys = new Set();

  for (const name of desiredOrder) {
    const norm = normalize(name);
    const match = normalizedToHeader.get(norm);
    if (match) {
      ordered.push(match);
      matchedKeys.add(norm);
    }
  }

  const extras = [];
  for (let i = 0; i < headers.length; i++) {
    const norm = normalizedOriginals[i];
    if (!matchedKeys.has(norm)) {
      extras.push(headers[i]);
    }
  }

  return ordered.concat(extras);
}


async function getHeader(req, res) {
    try {
      const { id } = req.params;
  
      if (!id || typeof id !== 'string' || id.trim().length === 0) {
        return res.status(400).json({ error: 'Template ID is required and must be a non-empty string' });
      }
  
      const headers = await Header.findAll({
        where: { templateId: id },
        attributes: ['id', 'name', 'columnType', 'criticalityLevel'],
        raw: true
      });

      const sortedHeaders = sortHeadersFlexibleMatch(headers);

      res.status(200).json(sortedHeaders);
    } catch (error) {
      console.error('Error fetching headers:', {
        message: error.message,
        stack: error.stack,
        templateId: req.params?.id,
      });
      res.status(500).json({ error: error.message || 'Internal server error' });
    }
}

async function getQualifiedHeadersFromDB(templateId) {
  const query = `
    WITH valid_data AS (
      SELECT 
        h.id AS "headerId", 
        TRIM(sd.value) AS value
      FROM "Header" h
      JOIN "SheetData" sd ON sd."headerId" = h.id
      WHERE h."templateId" = :templateId
        AND sd.value IS NOT NULL
        AND TRIM(sd.value) <> ''
    ),
    filtered_headers AS (
      SELECT 
        "headerId"
      FROM valid_data
      GROUP BY "headerId"
      HAVING COUNT(DISTINCT value) >= 2
    )
    SELECT h.id, h.name, h."criticalityLevel", h."columnType"
    FROM "Header" h
    JOIN filtered_headers fh ON fh."headerId" = h.id
  `;

  const results = await sequelize.query(query, {
    replacements: { templateId },
    type: sequelize.QueryTypes.SELECT,
  });

  return results;
}

// async function getQualifiedHeaders(req, res) {
//   try {
//     const { id: templateId } = req.params;

//     if (!templateId || typeof templateId !== 'string' || templateId.trim().length === 0) {
//       return res.status(400).json({ error: 'Template ID is required and must be a non-empty string' });
//     }

//     const qualifiedHeaders = await getQualifiedHeadersFromDB(templateId);
//     if (!qualifiedHeaders || qualifiedHeaders.length === 0) {
//       return res.status(404).json({ error: `No headers found` });
//     }

//     res.status(200).json(qualifiedHeaders);
//   } catch (error) {
//     console.error('Error fetching qualified headers:', error.message);
//     res.status(500).json({ error: error.message || 'Internal server error' });
//   }
// }


// async function getQualifiedHeaders(req, res) {
//   try {
//     const { id: templateId } = req.params;

//     if (!templateId || typeof templateId !== 'string' || templateId.trim().length === 0) {
//       return res.status(400).json({ error: 'Template ID is required and must be a non-empty string' });
//     }

//     const headers = await Header.findAll({ where: { templateId } });
//     if (!headers || headers.length === 0) {
//       return res.status(404).json({ error: 'No headers found for this template' });
//     }

//     const qualifiedHeaders = [];

//     for (const header of headers) {
//       const rawValues = await SheetData.findAll({
//         where: { headerId: header.id },
//         attributes: ['value'],
//       });

//       const cleaned = rawValues
//         .map(v => v.value?.trim())
//         .filter(val => val && val.toUpperCase() !== 'NULL');

//       if (cleaned.length === 0) continue; // Skip headers with no usable data

//       const uniqueValues = [];
//       const sampleSize = 20;

//       for (const val of cleaned) {
//         if (!uniqueValues.includes(val)) {
//           uniqueValues.push(val);
//           if (uniqueValues.length >= sampleSize) break;
//         }
//       }

//       const numericSample = uniqueValues.filter(val => /^-?\d+(\.\d+)?$/.test(val));
//       const numericConfidence = numericSample.length / uniqueValues.length;
//       const isLikelyNumeric = numericConfidence > 0.8;

//       let inferredType = 'category'; // default

//       if (isLikelyNumeric) {
//         inferredType = 'numeric';
//       } else if (uniqueValues.every(val => !isNaN(Date.parse(val)))) {
//         inferredType = 'date';
//       }

//       qualifiedHeaders.push({
//         id: header.id,
//         name: header.name,
//         inferredType,
//       });
//     }

//     if (qualifiedHeaders.length === 0) {
//       return res.status(404).json({ error: 'No qualified headers with usable data' });
//     }

//     res.status(200).json(qualifiedHeaders);

//   } catch (error) {
//     console.error('Error fetching qualified headers:', error.message);
//     res.status(500).json({ error: error.message || 'Internal server error' });
//   }
// }

function normalizedHeader(name) {
  return name?.toLowerCase().trim() ?? '';
}

const NUMERIC_RE = /^-?\d+(\.\d+)?$/;

async function getQualifiedHeaders(req, res) {
  try {
    const { id: templateId } = req.params;
    // sheetId scopes the value-sampling to one sheet so the
    // ("sheetId","headerId",value) index can serve an index-only scan.
    const sheetId = req.query.sheetId || req.body?.sheetId;

    if (!templateId || typeof templateId !== 'string' || templateId.trim().length === 0) {
      return res.status(400).json({ error: 'Template ID is required and must be a non-empty string' });
    }

    const headers = await Header.findAll({
      where: { templateId },
      attributes: ['id', 'name'],
      raw: true,
    });
    if (!headers || headers.length === 0) {
      return res.status(404).json({ error: 'No headers found for this template' });
    }

    const sampleSize = 30;
    const headerIds = headers.map(h => h.id);

    // Build the WHERE: scope to sheetId when provided (fast path, uses the
    // composite index). Falls back to all-sheets if no sheetId is passed.
    const sheetFilter = sheetId ? 'AND "sheetId" = :sheetId' : '';

    const sampleRows = await sequelize.query(`
      SELECT "headerId", "value"
      FROM (
        SELECT
          "headerId",
          "value",
          ROW_NUMBER() OVER (PARTITION BY "headerId" ORDER BY "value") AS rn
        FROM (
          SELECT DISTINCT "headerId", TRIM("value") AS "value"
          FROM "SheetData"
          WHERE "headerId" IN (:headerIds)
            ${sheetFilter}
            AND "value" IS NOT NULL
            AND TRIM("value") != ''
            AND UPPER(TRIM("value")) != 'NULL'
        ) dist
      ) ranked
      WHERE rn <= :sampleSize
    `, {
      replacements: sheetId
        ? { headerIds, sampleSize, sheetId }
        : { headerIds, sampleSize },
      type: sequelize.QueryTypes.SELECT,
    });

    const valuesByHeader = new Map();
    for (let i = 0; i < sampleRows.length; i++) {
      const row = sampleRows[i];
      let bucket = valuesByHeader.get(row.headerId);
      if (bucket === undefined) {
        bucket = [];
        valuesByHeader.set(row.headerId, bucket);
      }
      bucket.push(row.value);
    }

    const headerMap = new Map(headers.map(h => [h.id, h]));
    const qualifiedHeaders = [];

    for (const [headerId, uniqueValues] of valuesByHeader) {
      const header = headerMap.get(headerId);
      const len = uniqueValues.length;
      if (!header || len === 0) continue;

      let numericCount = 0;
      let allDates = true;
      for (let i = 0; i < len; i++) {
        const val = uniqueValues[i];
        if (NUMERIC_RE.test(val)) numericCount++;
        if (allDates && isNaN(Date.parse(val))) allDates = false;
      }

      const numericConfidence = numericCount / len;

      let inferredType = 'category';
      if (numericConfidence > 0.8) {
        inferredType = 'numeric';
      } else if (allDates) {
        inferredType = 'date';
      }

      qualifiedHeaders.push({ id: header.id, name: header.name, inferredType });
    }

    if (qualifiedHeaders.length === 0) {
      return res.status(404).json({ error: 'No qualified headers with usable data' });
    }

    const orderMap = new Map(desiredOrder.map((name, i) => [normalizedHeader(name), i]));
    const rankOf = new Map(
      qualifiedHeaders.map(h => [h, orderMap.get(normalizedHeader(h.name)) ?? Infinity])
    );
    qualifiedHeaders.sort((a, b) => rankOf.get(a) - rankOf.get(b));

    res.status(200).json(qualifiedHeaders);

  } catch (error) {
    console.error('Error fetching qualified headers:', error.message);
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
}


async function exportHeaders(req, res) {
    try {
        const { templateName, templateId } = req.body;
    
        if (!templateName || templateName.trim().length === 0) {
          return res.status(400).json({ error: 'Template Name is required and must be a non-empty string' });
        }

        const headers = await Header.findAll({
          where: { templateId },
          attributes: ['id', 'name', 'columnType', 'criticalityLevel'],
        });

        const excelBuffer = await exportHeader(templateName, headers);
        // Set response headers
        res.setHeader('Content-Disposition', `attachment; filename="${templateName} Template.xlsx"`);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.send(excelBuffer);

    } catch (error) {
        res.status(500).json({ error: error.message || 'Internal server error' });
    }
}

async function validateMappedTemplate(id) {
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error('mappingTemplateId must be a valid UUID');
  }

  const template = await MappingTemplate.findByPk(id);
  if (!template) {
    throw new Error('MappingTemplate does not exist');
  }
  return template;
}

async function validateTemplate(id) {
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error('templateId must be a valid UUID'); // Fixed error message
  }

  const template = await Template.findByPk(id);
  if (!template) {
    throw new Error('Template does not exist');
  }
  return template;
}

async function getHeadersWithMapHeaders(req, res) {
  try {
    const { templateId, mappingtemplateId } = req.query;

    await validateTemplate(templateId);
    await validateMappedTemplate(mappingtemplateId);

    const headers = await Header.findAll({
      where: { templateId },
      attributes: ['id', 'name', 'criticalityLevel'],
      include: [
        {
          model: MapHeader,
          where: { mappingTemplateId: mappingtemplateId },
          attributes: ['id','name', 'headerId', 'createdAt'],
          required: false,
          separate: true,
          order: [['createdAt', 'ASC']],
        },
      ],
    });

    if (!headers || headers.length === 0) {
      return res.status(404).json({ error: `No headers found for templateId ${templateId}` });
    }

    const sortedHeaders = sortHeadersFlexibleMatch(headers);

    res.status(200).json(sortedHeaders);
  } catch (error) {
    console.error(`Error retrieving headers with mapHeaders: ${error.message}`, error.stack);
    res.status(500).json({ error: error.message });
  }
}


async function getMapHeaders({ templateId, mappingTemplateId, fileHeaders }) {
  // Fetch Headers for templateId
  const headers = await Header.findAll({
    where: { templateId },
    attributes: ['id', 'name', 'criticalityLevel', 'columnType'],
  });

  if (!headers || headers.length === 0) {
    throw new Error(`No headers found for templateId: ${templateId}`);
  }

  // Create a map of Header names for lookup
  const headerNameToInfo = new Map(
    headers.map(h => [
      h.name.toLowerCase(),
      { id: h.id, name: h.name, criticalityLevel: h.criticalityLevel, columnType: h.columnType },
    ])
  );

  // Initialize headerMap
  const headerMap = new Map(); // fileHeader (lowercase) -> { id, name, criticalityLevel, columnType }

  // If mappingTemplateId is provided, fetch MapHeaders
  let mapHeaders = [];
  if (mappingTemplateId) {
    mapHeaders = await MapHeader.findAll({
      where: { mappingTemplateId },
      attributes: ['name', 'headerId'],
    });
  }

  // Map file headers
  for (const fileHeader of fileHeaders) {
    const fileHeaderLower = fileHeader.toLowerCase();

    if (mappingTemplateId) {
      // Check MapHeader mapping
      const mapHeader = mapHeaders.find(mh => mh.name.toLowerCase() === fileHeaderLower);
      if (mapHeader) {
        const header = headers.find(h => h.id === mapHeader.headerId);
        if (header) {
          headerMap.set(fileHeaderLower, {
            id: header.id,
            name: header.name,
            criticalityLevel: header.criticalityLevel,
            columnType: header.columnType,
          });
          continue;
        }
      }
    }

    // Fallback to Header.name match (if no MapHeader or no mappingTemplateId)
    if (headerNameToInfo.has(fileHeaderLower)) {
      headerMap.set(fileHeaderLower, headerNameToInfo.get(fileHeaderLower));
    }
    // Skip unmapped headers
  }

  return { headers, headerMap };
}


async function getHeaderID(templateId) {
  try {
    const header = await Header.findOne({
      where: {
        name: "MatrixPop",
        templateId: templateId
      },
      attributes: ['id']
    });
    
    return header ? header.id : null;
  } catch (error) {
    console.error('Error fetching header ID:', error);
    throw error;
  }
}


async function createRunTimeHeader(req, res) {
  const transaction = await sequelize.transaction();
  try {
    const { templateId, sheetId, name, criticalityLevel, columnType } = req.body;

    if (!templateId || templateId.trim().length === 0) {
      throw new Error('Template ID is required and must be non-empty');
    }

    if (!sheetId || sheetId.trim().length === 0) {
      throw new Error('sheetId is required and must be non-empty');
    }

    // Validate inputs
    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      throw new Error('Name is required and must be a non-empty string');
    }
    if (!criticalityLevel || !['1', '2', '3'].includes(criticalityLevel)) {
      throw new Error("Criticality level must be one of '1', '2', '3'");
    }
    if (!columnType || !['text', 'integer', 'decimal', 'Date', 'Y/N', 'number', 'character'].includes(columnType)) {
      throw new Error("Column type must be one of 'text', 'integer', 'decimal', 'Date', 'Y/N', 'number', 'character'");
    }

    // Create OperationLog entry
    const operationLog = await OperationLog.create(
      {
        id: uuidv4(),
        templateId,
        sheetId,
        operationType: 'ADD_HEADER',
      },
      { transaction }
    );

    // Create new Header
    const header = await Header.create(
      {
        id: uuidv4(),
        name: name.trim(),
        criticalityLevel,
        columnType,
        templateId,
      },
      { transaction }
    );

    // Find maximum rowIndex for the template by joining with Header
    const [result] = await sequelize.query(
      `
      SELECT MAX(sd."rowIndex") as "maxRow"
      FROM "SheetData" sd
      JOIN "Header" h ON sd."headerId" = h.id
      WHERE h."templateId" = :templateId AND sd."sheetId" = :sheetId
      `,
      {
        replacements: { templateId, sheetId },
        type: sequelize.QueryTypes.SELECT,
        transaction,
      }
    );

    const maxRow = result?.maxRow - 1 || 0;

    // Create empty SheetData entries for all rows for the new header
    const sheetDataEntries = [];
    const snapshotEntries = [];

    for (let i = 0; i <= maxRow; i++) {
      const sheetDataId = uuidv4();
      sheetDataEntries.push({
        id: sheetDataId,
        rowIndex: i+1,
        value: "",
        headerId: header.id,
        sheetId
      });

      // Create snapshot for potential revert
      snapshotEntries.push({
        id: uuidv4(),
        operationLogId: operationLog.id,
        headerId: header.id,
        sheetId,
        rowIndex: i,
        originalValue: "",
        newValue: "",
        changeType: 'INSERT',
      });
    }

    // Bulk create SheetData entries
    await SheetData.bulkCreate(sheetDataEntries, { transaction });

    // Bulk create SheetDataSnapshot entries
    await SheetDataSnapshot.bulkCreate(snapshotEntries, { transaction });

    await transaction.commit();
    res.status(200).json({
      message: "Header created successfully",
      headerId: header.id,
      operationLogId: operationLog.id,
    });
  } catch (error) {
    await transaction.rollback();
    res.status(500).json({ error: error.message });
  }
}


module.exports = {
  createHeader,
  updateHeader,
  deleteHeader,
  getHeader,
  exportHeaders,
  getHeadersWithMapHeaders,
  getMapHeaders,
  getHeaderID,
  createRunTimeHeader,
  getQualifiedHeaders,
  createBaseHeader
};